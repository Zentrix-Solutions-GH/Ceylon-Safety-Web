// L-004: the Insights group is gated on orders.export, which was seeded for the
// admin role (20261125000001_orders_export_permission.sql) but never added to
// ADMIN_PERMISSIONS, so an Admin never saw the group.
//
// UserRole is "super_admin" | "admin" | "editor" — those are the only roles that
// reach AdminSidebar at all. A customer or a signed-out visitor never gets this far:
// middleware answers /admin/** with 404 for a customer and a redirect when signed out
// (covered by __tests__/middleware-matrix.test.ts, "AC5 — /admin/** route matrix" and
// "EC3 — customer accessing /admin returns 404 not 403"), and app/admin/layout.tsx
// re-checks the staff allowlist before rendering the shell.

import { render, screen, within } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import * as React from "react";
import AdminSidebar from "@/app/admin/AdminSidebar";
import { PERMISSION_MAP } from "@/lib/auth/permissions";
import type { UserRole } from "@/types/auth";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin",
  useRouter: () => ({ push: vi.fn() }),
}));

function renderAs(role: UserRole) {
  render(
    <AdminSidebar
      role={role}
      badgeCounts={{ comments: 0, bankTransfers: 0, downloadRequests: 0 }}
      ordersNeedingReview={false}
      open={true}
      onClose={vi.fn()}
    />
  );
}

// Scope every assertion to the sidebar's own nav landmark. An unscoped
// getByText("Insights") would also match a heading or badge rendered elsewhere
// on the page, so the test could pass on the wrong node.
function nav(): HTMLElement {
  return screen.getByRole("navigation", { name: /admin navigation/i });
}

function insightsGroup(): HTMLElement | null {
  return within(nav()).queryByText("Insights");
}

function exportLink(): HTMLElement | null {
  return within(nav()).queryByRole("link", { name: /orders export/i });
}

describe("L-004: Insights group visibility, one case per role", () => {
  it("super_admin sees the Insights group and the Orders export link", () => {
    renderAs("super_admin");
    expect(insightsGroup()).toBeInTheDocument();
    expect(exportLink()).toHaveAttribute("href", "/admin/reports");
  });

  it("admin sees the Insights group and the Orders export link", () => {
    renderAs("admin");
    expect(insightsGroup()).toBeInTheDocument();
    expect(exportLink()).toHaveAttribute("href", "/admin/reports");
  });

  it("editor does not see the Insights group", () => {
    renderAs("editor");
    expect(insightsGroup()).not.toBeInTheDocument();
    expect(exportLink()).toBeNull();
  });
});

describe("L-004: the permission map itself", () => {
  it("admin has orders.export", () => {
    expect(PERMISSION_MAP.admin).toContain("orders.export");
  });

  it("editor does not have orders.export", () => {
    expect(PERMISSION_MAP.editor).not.toContain("orders.export");
  });

  it("admin map length still matches the seeded admin row count (seed.test.sql AC4)", () => {
    // Both numbers must move together.
    // 21 = 18 original + orders.export (L-004) + dashboard.view (L-001) + email_logs.read (L-018).
    expect(PERMISSION_MAP.admin).toHaveLength(21);
  });
});

describe("L-022: Articles link visibility, one case per role", () => {
  function articlesLink(): HTMLElement | null {
    return within(nav()).queryByRole("link", { name: /^articles$/i });
  }

  it.each(["super_admin", "admin", "editor"] as const)("%s sees the Articles link", (role) => {
    renderAs(role);
    expect(articlesLink()).toHaveAttribute("href", "/admin/articles");
  });

  // UserRole has no customer value; the cast proves the sidebar fails closed.
  it("a signed-in customer does not see the Articles link", () => {
    renderAs("customer" as UserRole);
    expect(articlesLink()).toBeNull();
  });
});
