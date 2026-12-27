// L-001: the comment preview as a user sees it — the real data layer feeds the
// real page, so the §6 truncation is checked on rendered output.

import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import * as React from "react";

const LONG_BODY = vi.hoisted(() => "a".repeat(60) + "TAIL-THAT-MUST-BE-CUT");

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({
  requireStaff: vi.fn(async () => ({ ok: true, user: { id: "u1" } })),
}));
vi.mock("@/lib/admin/today", () => ({
  getSuperAdminIdsStrict: vi.fn(async () => []),
  countComments: vi.fn(async () => ({ count: 1, oldestAt: null })),
}));
vi.mock("@/lib/supabase/server", () => {
  const rows: Record<string, unknown[]> = {
    admin_dashboard_monthly: Array.from({ length: 12 }, (_, i) => ({
      month_start: `2026-${String(i + 1).padStart(2, "0")}-01`,
      gross_cents: 0,
      paid_orders: 0,
      users_total: 0,
    })),
    admin_dashboard_counters: [{}],
    article_comments: [
      {
        id: "c1",
        body: LONG_BODY,
        created_at: "2026-12-20T10:00:00Z",
        profiles: { display_name: "Nimal" },
      },
    ],
  };
  const from = (table: string) => {
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "not", "is", "lte", "order", "limit"]) chain[m] = () => chain;
    chain.then = (resolve: (v: unknown) => unknown) =>
      Promise.resolve({ data: rows[table] ?? [], error: null }).then(resolve);
    return chain;
  };
  return {
    createSupabaseServerClient: vi.fn(async () => ({ from })),
    createSupabaseServiceRoleClient: vi.fn(() => ({ from })),
  };
});

import Page from "@/app/admin/dashboard/page";

describe("§6 comment preview on the rendered page", () => {
  it("cuts a long body at 60 characters with an ellipsis", async () => {
    const { container } = render((await Page()) as React.ReactElement);
    expect(screen.getByText(`— ${"a".repeat(60)}…`)).toBeInTheDocument();
    expect(container).not.toHaveTextContent("TAIL-THAT-MUST-BE-CUT");
  });
});
