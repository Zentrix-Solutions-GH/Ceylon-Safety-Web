// L-017 / L-018: AdminSidebar — per-role nav link visibility tests

import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import * as React from "react";

// ─── Mocks ───────────────────────────────────────────────────────────────────

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin",
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/lib/config", () => ({
  publicConfig: { appUrl: "http://localhost:3000" },
}));

// ─── Helpers ─────────────────────────────────────────────────────────────────

import AdminSidebar from "../AdminSidebar";
import type { UserRole } from "@/types/auth";

function renderSidebar(role: UserRole) {
  return render(
    <AdminSidebar
      role={role}
      badgeCounts={null}
      open={true}
      onClose={vi.fn()}
    />
  );
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("AdminSidebar — Audit log link visibility by role", () => {
  it("super_admin: Audit log link is visible", () => {
    renderSidebar("super_admin");
    expect(screen.getByRole("link", { name: /audit log/i })).toBeInTheDocument();
  });

  it("admin: Audit log link is NOT visible (superAdminOnly group)", () => {
    renderSidebar("admin");
    expect(screen.queryByRole("link", { name: /audit log/i })).not.toBeInTheDocument();
  });

  it("editor: Audit log link is NOT visible (superAdminOnly group)", () => {
    renderSidebar("editor");
    expect(screen.queryByRole("link", { name: /audit log/i })).not.toBeInTheDocument();
  });
});

describe("AdminSidebar — Videos link visibility by role (L-011)", () => {
  it.each(["super_admin", "admin", "editor"] as const)("%s: Videos link is visible", (role) => {
    renderSidebar(role);
    expect(screen.getByRole("link", { name: "Videos" })).toHaveAttribute("href", "/admin/videos");
  });

  it("customer: Videos link is NOT visible", () => {
    renderSidebar("customer" as UserRole);
    expect(screen.queryByRole("link", { name: "Videos" })).not.toBeInTheDocument();
  });
});

describe("AdminSidebar — Comments link visibility by role (L-010)", () => {
  it.each(["super_admin", "admin", "editor"] as const)("%s: Comments link is visible", (role) => {
    renderSidebar(role);
    expect(screen.getByRole("link", { name: "Comments" })).toHaveAttribute("href", "/admin/comments");
  });

  // A role with no comments.moderate row (a customer is not a UserRole).
  it("a role without comments.moderate: no Comments link", () => {
    renderSidebar("customer" as UserRole);
    expect(screen.queryByRole("link", { name: "Comments" })).not.toBeInTheDocument();
  });
});

describe("AdminSidebar — Users and Settings links by role", () => {
  it.each([
    ["super_admin", true],
    ["admin", true],
    ["editor", false],
  ] as const)("%s: visible is %s", (role, visible) => {
    renderSidebar(role);
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs.includes("/admin/users")).toBe(visible);
    expect(hrefs.includes("/admin/settings")).toBe(visible);
    expect(hrefs).toContain("/admin/articles");
  });
});

describe("AdminSidebar — Email log link visibility by role", () => {
  it("super_admin: Email log link is visible with correct href", () => {
    renderSidebar("super_admin");
    const link = screen.getByRole("link", { name: /email log/i });
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute("href", "/admin/email-logs");
  });

  it("admin: Email log link is visible with correct href", () => {
    renderSidebar("admin");
    const link = screen.getByRole("link", { name: /email log/i });
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute("href", "/admin/email-logs");
  });

  it("editor: Email log link is NOT visible (lacks email_logs.read permission)", () => {
    renderSidebar("editor");
    expect(screen.queryByRole("link", { name: /email log/i })).not.toBeInTheDocument();
  });
});
