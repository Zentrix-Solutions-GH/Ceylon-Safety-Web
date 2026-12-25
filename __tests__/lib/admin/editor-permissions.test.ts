// S-039 EC2: Editor permissions exclude users.read, users.suspend, settings.site.
// This test guards against accidental widening of the editor permission set.

import { describe, it, expect } from "vitest";
import { PERMISSION_MAP } from "@/lib/auth/permissions";

describe("Editor permission set (EC2, Q63 confirmed 2026-11-03)", () => {
  const editorPerms = PERMISSION_MAP.editor;

  it("EC2: editor cannot access users.read", () => {
    expect(editorPerms).not.toContain("users.read");
  });

  it("EC2: editor cannot access users.suspend", () => {
    expect(editorPerms).not.toContain("users.suspend");
  });

  it("EC2: editor cannot access settings.site", () => {
    expect(editorPerms).not.toContain("settings.site");
  });

  it("EC2: editor has all other admin permissions (15 rows)", () => {
    // Drift guard, same contract as the admin count below: this number and the
    // seeded editor rows in seed.test.sql must move together. Adding an editor
    // permission without updating both is the L-004 defect in miniature.
    expect(editorPerms).toHaveLength(15);
  });

  it("EC2: admin has all 21 permissions including the three excluded from editor", () => {
    const adminPerms = PERMISSION_MAP.admin;
    expect(adminPerms).toContain("users.read");
    expect(adminPerms).toContain("users.suspend");
    expect(adminPerms).toContain("settings.site");
    // L-001: dashboard.view — Super Admin and Admin only (dashboard design §8.3).
    expect(adminPerms).toContain("dashboard.view");
    // L-004: orders.export was seeded but missing from the map.
    expect(adminPerms).toContain("orders.export");
    // L-018: email_logs.read — Admin only, Editor excluded (design §4.5 rule 2).
    expect(adminPerms).toContain("email_logs.read");
    // 21 = 18 base + orders.export (L-004) + dashboard.view (L-001) + email_logs.read (L-018).
    expect(adminPerms).toHaveLength(21);
  });

  it("L-001: editor does not get dashboard.view (owner decision, design §8.3)", () => {
    expect(editorPerms).not.toContain("dashboard.view");
  });

  it("EC2: editor still does not get orders.export (L-004)", () => {
    expect(editorPerms).not.toContain("orders.export");
  });

  it("L-018: editor does not get email_logs.read (design §4.5 rule 2)", () => {
    expect(editorPerms).not.toContain("email_logs.read");
  });
});
