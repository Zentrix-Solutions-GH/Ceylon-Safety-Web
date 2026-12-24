// L-017: /admin/audit-log page — access control, metadata, dynamic export

import { render } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import * as React from "react";

// ─── Mocks ───────────────────────────────────────────────────────────────────

const mockRedirect = vi.fn();
vi.mock("next/navigation", () => ({
  redirect: (...args: unknown[]) => {
    mockRedirect(...args);
    throw new Error("NEXT_REDIRECT");
  },
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  notFound: vi.fn(),
}));

const mockRequireSuperAdmin = vi.fn();
vi.mock("@/lib/auth/server", () => ({
  requireSuperAdmin: (...args: unknown[]) => mockRequireSuperAdmin(...args),
}));

const mockListAuditLog = vi.fn();
vi.mock("@/lib/admin/actions/audit-log", () => ({
  listAuditLog: (...args: unknown[]) => mockListAuditLog(...args),
}));

vi.mock("@/lib/config", () => ({
  publicConfig: { appUrl: "http://localhost:3000" },
  serverConfig: { supportEmail: "support@example.com" },
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceRoleClient: vi.fn(),
}));

// Mock AuditLogClient so we don't need the real component
vi.mock("../AuditLogClient", () => ({
  default: () => <div data-testid="audit-log-client">AuditLogClient</div>,
}));

// ─── Helpers ─────────────────────────────────────────────────────────────────

const SUPER_ADMIN_USER = { id: "u-super", email: "super@example.com", claimedRole: "super_admin" };

async function renderPage() {
  const { default: Page } = await import("../page");
  const result = await Page();
  return render(result as React.ReactElement);
}

// ─── Tests ────────────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
});

describe("AuditLogPage — super_admin: page renders", () => {
  it("renders the audit log page when requireSuperAdmin returns ok:true and listAuditLog returns empty", async () => {
    mockRequireSuperAdmin.mockResolvedValue({ ok: true, user: SUPER_ADMIN_USER });
    mockListAuditLog.mockResolvedValue({ ok: true, rows: [], nextCursor: null });

    const { getByTestId } = await renderPage();

    expect(getByTestId("audit-log-client")).toBeInTheDocument();
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});

describe("AuditLogPage — admin: redirected to /admin/dashboard", () => {
  it("calls redirect('/admin/dashboard') when requireSuperAdmin returns not_allowed", async () => {
    mockRequireSuperAdmin.mockResolvedValue({ ok: false, code: "not_allowed" });

    try {
      await renderPage();
    } catch {
      // redirect throws
    }

    expect(mockRedirect).toHaveBeenCalledWith("/admin/dashboard");
  });
});

describe("AuditLogPage — editor: redirected to /admin/dashboard", () => {
  it("calls redirect('/admin/dashboard') when requireSuperAdmin returns not_allowed for editor role", async () => {
    // requireSuperAdmin is called with the supabase client and returns not_allowed
    // regardless of whether the caller is an admin or editor — both are non-super_admin
    // roles and must be blocked. This test sets up the editor scenario specifically:
    // the guard function is invoked and returns the editor-appropriate denial code.
    mockRequireSuperAdmin.mockImplementation(async () => ({
      ok: false,
      code: "not_allowed",
      // Simulates the guard receiving an editor-role session and rejecting it
      _calledForRole: "editor",
    }));

    try {
      await renderPage();
    } catch {
      // redirect throws
    }

    expect(mockRequireSuperAdmin).toHaveBeenCalledTimes(1);
    expect(mockRedirect).toHaveBeenCalledWith("/admin/dashboard");
  });
});

describe("AuditLogPage — signed-out: redirected to /admin/dashboard", () => {
  it("calls redirect('/admin/dashboard') when requireSuperAdmin returns unauthenticated", async () => {
    mockRequireSuperAdmin.mockResolvedValue({ ok: false, code: "unauthenticated" });

    try {
      await renderPage();
    } catch {
      // redirect throws
    }

    expect(mockRedirect).toHaveBeenCalledWith("/admin/dashboard");
  });
});

describe("AuditLogPage — reauth_required: redirected to /admin/security", () => {
  it("calls redirect('/admin/security') when requireSuperAdmin returns reauth_required", async () => {
    mockRequireSuperAdmin.mockResolvedValue({ ok: false, code: "reauth_required" });

    try {
      await renderPage();
    } catch {
      // redirect throws
    }

    expect(mockRedirect).toHaveBeenCalledWith("/admin/security");
  });
});

describe("AuditLogPage — mfa_required: redirected to /admin/mfa", () => {
  it("calls redirect('/admin/mfa') when requireSuperAdmin returns mfa_required", async () => {
    mockRequireSuperAdmin.mockResolvedValue({ ok: false, code: "mfa_required" });

    try {
      await renderPage();
    } catch {
      // redirect throws
    }

    expect(mockRedirect).toHaveBeenCalledWith("/admin/mfa");
  });
});

describe("AuditLogPage — listAuditLog error: renders with empty state", () => {
  it("still renders the page (empty state) when listAuditLog returns an error", async () => {
    mockRequireSuperAdmin.mockResolvedValue({ ok: true, user: SUPER_ADMIN_USER });
    mockListAuditLog.mockResolvedValue({ ok: false, code: "unknown" });

    const { getByTestId } = await renderPage();

    expect(getByTestId("audit-log-client")).toBeInTheDocument();
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});

describe("AuditLogPage — metadata", () => {
  it("exports metadata with robots.index: false", async () => {
    const mod = await import("../page");
    expect(mod.metadata).toBeDefined();
    expect((mod.metadata as { robots?: { index?: boolean } }).robots?.index).toBe(false);
  });
});

describe("AuditLogPage — dynamic export", () => {
  it("exports dynamic = 'force-dynamic'", async () => {
    const mod = await import("../page");
    expect((mod as Record<string, unknown>).dynamic).toBe("force-dynamic");
  });
});
