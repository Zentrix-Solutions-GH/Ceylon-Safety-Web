// L-001: the Dashboard sidebar item — design §8.3 and §8.5.
// One assertion per row of the §8.5 access table that has a sidebar column.
// A hidden link is NOT access control (the page and the data layer each check
// independently) — this only proves the navigation matches the owner's decision.

import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import * as React from "react";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin",
  useRouter: () => ({ push: vi.fn() }),
}));

import AdminSidebar from "@/app/admin/AdminSidebar";
import { t } from "@/messages/en";
import type { UserRole } from "@/types/auth";

function renderFor(role: string) {
  render(
    <AdminSidebar
      role={role as UserRole}
      badgeCounts={null}
      open
      onClose={() => {}}
    />
  );
}

function dashboardLink() {
  return screen
    .queryAllByRole("link", { name: t("admin.nav.dashboard") })
    .find((el) => el.getAttribute("href") === "/admin/dashboard");
}

describe("§8.5 sidebar: Dashboard item visibility per role", () => {
  it("Super Admin sees the Dashboard link", () => {
    renderFor("super_admin");
    expect(dashboardLink()).toBeDefined();
  });

  it("Admin sees the Dashboard link", () => {
    renderFor("admin");
    expect(dashboardLink()).toBeDefined();
  });

  it("Editor does not see the Dashboard link", () => {
    renderFor("editor");
    expect(dashboardLink()).toBeUndefined();
  });

  it("another staff role does not see the Dashboard link", () => {
    renderFor("support");
    expect(dashboardLink()).toBeUndefined();
  });

  it("a signed-in customer does not see the Dashboard link", () => {
    renderFor("customer");
    expect(dashboardLink()).toBeUndefined();
  });

  it("points at /admin/dashboard and sits beside Today", () => {
    renderFor("admin");
    const link = dashboardLink();
    expect(link).toBeDefined();
    expect(link).toHaveAttribute("href", "/admin/dashboard");

    // Directly under the Today group (§8.3): Dashboard is the second nav link.
    const hrefs = screen
      .getAllByRole("link")
      .map((el) => el.getAttribute("href"));
    expect(hrefs.slice(0, 2)).toEqual(["/admin", "/admin/dashboard"]);
  });
});
