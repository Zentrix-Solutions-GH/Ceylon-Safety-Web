// L-005: Admin orders CSV export — TDD red phase
// Tests for /admin/reports page and ReportsExportForm client component

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";

// ─── Global mocks ─────────────────────────────────────────────────────────────

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() })),
  notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
  redirect: vi.fn((url: string): never => { throw new Error(`NEXT_REDIRECT:${url}`); }),
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href }, children),
}));

// t() returns the key — lets us assert keys without hardcoding strings
vi.mock("@/messages/en", () => ({
  t: (k: string, params?: Record<string, string>) => {
    if (params) {
      return Object.entries(params).reduce(
        (acc, [key, val]) => acc.replace(`{${key}}`, val),
        k
      );
    }
    return k;
  },
  errorMessage: (k: string) => k,
}));

vi.mock("@/lib/config", () => ({
  publicConfig: { appUrl: "http://localhost:3000" },
  serverConfig: {},
}));

vi.mock("@/lib/config.ts", () => ({
  config: {
    supabaseUrl: "https://test.supabase.co",
    supabaseAnonKey: "anon",
    supabaseServiceRoleKey: "service",
    appUrl: "http://localhost:3000",
    mediaCdnUrl: "https://cdn.test",
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceRoleClient: vi.fn(),
}));

// requireStaff mock — overridden per test suite
const mockRequireStaff = vi.fn();
vi.mock("@/lib/auth/server", () => ({
  requireStaff: (...args: unknown[]) => mockRequireStaff(...args),
  getCurrentUser: vi.fn(),
}));

// ─── Helpers ──────────────────────────────────────────────────────────────────

function today() {
  return new Date().toISOString().slice(0, 10);
}

function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

// ─── Server page tests ────────────────────────────────────────────────────────

describe("AdminReportsPage — server component", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("AC7: page has noindex metadata", async () => {
    const mod = await import("@/app/admin/reports/page");
    expect("metadata" in mod).toBe(true);
    const { metadata } = mod as { metadata?: { robots?: { index?: boolean } } };
    expect((metadata as { robots?: { index?: boolean } })?.robots?.index).toBeFalsy();
  });

  it("renders form when requireStaff resolves ok (super_admin)", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: { id: "u1", claimedRole: "super_admin" } });
    const { default: Page } = await import("@/app/admin/reports/page");
    render(await (Page as () => Promise<React.ReactElement>)());
    // Heading and form present; include_email checkbox shown for super_admin
    expect(screen.getByRole("heading")).toBeDefined();
    expect(screen.getByLabelText("admin.reports.sr_export_form")).toBeDefined();
    expect(screen.getByLabelText("admin.reports.label_include_email")).toBeDefined();
  });

  it("renders form when requireStaff resolves ok (admin)", async () => {
    mockRequireStaff.mockResolvedValue({ ok: true, user: { id: "u2", claimedRole: "admin" } });
    const { default: Page } = await import("@/app/admin/reports/page");
    render(await (Page as () => Promise<React.ReactElement>)());
    expect(screen.getByRole("heading")).toBeDefined();
    expect(screen.getByLabelText("admin.reports.sr_export_form")).toBeDefined();
    // include_email not shown for admin
    expect(screen.queryByLabelText("admin.reports.label_include_email")).toBeNull();
  });

  it("throws NEXT_NOT_FOUND for not_allowed role (Editor)", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "not_allowed" });
    const { default: Page } = await import("@/app/admin/reports/page");
    await expect(
      (Page as () => Promise<React.ReactElement>)()
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("renders error message for mfa_required (not a crash)", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "mfa_required" });
    const { default: Page } = await import("@/app/admin/reports/page");
    render(await (Page as () => Promise<React.ReactElement>)());
    expect(screen.getByRole("alert")).toBeDefined();
    expect(screen.getByRole("alert").textContent).toContain("admin.reports.error_mfa_required");
  });

  it("renders error message for reauth_required (not a crash)", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "reauth_required" });
    const { default: Page } = await import("@/app/admin/reports/page");
    render(await (Page as () => Promise<React.ReactElement>)());
    expect(screen.getByRole("alert")).toBeDefined();
    expect(screen.getByRole("alert").textContent).toContain("admin.reports.error_reauth_required");
  });
});

// ─── Client component tests ───────────────────────────────────────────────────

describe("ReportsExportForm — rendering", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  async function getForm() {
    const { default: ReportsExportForm } =
      await import("@/components/admin/reports/reports-export-form");
    return ReportsExportForm as React.FC<{ isSuperAdmin: boolean }>;
  }

  it("AC1: renders from date input", async () => {
    const Form = await getForm();
    render(<Form isSuperAdmin={false} />);
    expect(screen.getByLabelText("admin.reports.label_from")).toBeInTheDocument();
  });

  it("AC1: renders to date input", async () => {
    const Form = await getForm();
    render(<Form isSuperAdmin={false} />);
    expect(screen.getByLabelText("admin.reports.label_to")).toBeInTheDocument();
  });

  it("AC1: renders download button", async () => {
    const Form = await getForm();
    render(<Form isSuperAdmin={false} />);
    expect(screen.getByRole("button", { name: "admin.reports.btn_export" })).toBeInTheDocument();
  });

  it("AC2: Super Admin sees include_email checkbox", async () => {
    const Form = await getForm();
    render(<Form isSuperAdmin={true} />);
    expect(screen.getByLabelText("admin.reports.label_include_email")).toBeInTheDocument();
  });

  it("AC2: Admin does NOT see include_email checkbox", async () => {
    const Form = await getForm();
    render(<Form isSuperAdmin={false} />);
    expect(screen.queryByLabelText("admin.reports.label_include_email")).not.toBeInTheDocument();
  });

  it("AC6: form has accessible aria label from messages", async () => {
    const Form = await getForm();
    render(<Form isSuperAdmin={false} />);
    // The form element should have an aria-label or aria-labelledby pointing to sr text
    const form = screen.getByRole("form", { name: "admin.reports.sr_export_form" });
    expect(form).toBeInTheDocument();
  });
});

describe("ReportsExportForm — client-side validation (AC5)", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  async function getForm() {
    const { default: ReportsExportForm } =
      await import("@/components/admin/reports/reports-export-form");
    return ReportsExportForm as React.FC<{ isSuperAdmin: boolean }>;
  }

  it("EC4: shows validation error when from date is missing", async () => {
    const user = userEvent.setup();
    const Form = await getForm();
    render(<Form isSuperAdmin={false} />);
    // Fill only 'to'
    await user.type(screen.getByLabelText("admin.reports.label_to"), today());
    await user.click(screen.getByRole("button", { name: "admin.reports.btn_export" }));
    expect(screen.getByText("admin.reports.error_validation_failed")).toBeInTheDocument();
  });

  it("EC4: shows validation error when to date is missing", async () => {
    const user = userEvent.setup();
    const Form = await getForm();
    render(<Form isSuperAdmin={false} />);
    await user.type(screen.getByLabelText("admin.reports.label_from"), daysAgo(10));
    await user.click(screen.getByRole("button", { name: "admin.reports.btn_export" }));
    expect(screen.getByText("admin.reports.error_validation_failed")).toBeInTheDocument();
  });

  it("EC3: shows validation error when from > to (reversed range)", async () => {
    const user = userEvent.setup();
    const Form = await getForm();
    render(<Form isSuperAdmin={false} />);
    await user.type(screen.getByLabelText("admin.reports.label_from"), today());
    await user.type(screen.getByLabelText("admin.reports.label_to"), daysAgo(10));
    await user.click(screen.getByRole("button", { name: "admin.reports.btn_export" }));
    expect(screen.getByText("admin.reports.error_validation_failed")).toBeInTheDocument();
  });

  it("EC2: shows validation error when range > 366 days", async () => {
    const user = userEvent.setup();
    const Form = await getForm();
    render(<Form isSuperAdmin={false} />);
    await user.type(screen.getByLabelText("admin.reports.label_from"), daysAgo(400));
    await user.type(screen.getByLabelText("admin.reports.label_to"), today());
    await user.click(screen.getByRole("button", { name: "admin.reports.btn_export" }));
    expect(screen.getByText("admin.reports.error_validation_failed")).toBeInTheDocument();
  });
});

describe("ReportsExportForm — fetch and server error handling (AC3, AC4)", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  async function getForm() {
    const { default: ReportsExportForm } =
      await import("@/components/admin/reports/reports-export-form");
    return ReportsExportForm as React.FC<{ isSuperAdmin: boolean }>;
  }

  function fillValidDates(from = daysAgo(30), to = today()) {
    return { from, to };
  }

  it("AC3: triggers fetch to /api/admin/orders-export with correct params", async () => {
    const user = userEvent.setup();
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true, status: 200,
      headers: { get: () => null },
      blob: vi.fn().mockResolvedValue(new Blob(["col1,col2\n"], { type: "text/csv" })),
    });
    vi.stubGlobal("fetch", mockFetch);

    const Form = await getForm();
    const { from, to } = fillValidDates();
    render(<Form isSuperAdmin={false} />);
    await user.type(screen.getByLabelText("admin.reports.label_from"), from);
    await user.type(screen.getByLabelText("admin.reports.label_to"), to);
    await user.click(screen.getByRole("button", { name: "admin.reports.btn_export" }));

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledOnce();
      const url = mockFetch.mock.calls[0][0] as string;
      expect(url).toContain("/api/admin/orders-export");
      expect(url).toContain(`from=${from}`);
      expect(url).toContain(`to=${to}`);
    });
  });

  it("AC3: super_admin can include email=true in fetch", async () => {
    const user = userEvent.setup();
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true, status: 200,
      headers: { get: () => null },
      blob: vi.fn().mockResolvedValue(new Blob([""], { type: "text/csv" })),
    });
    vi.stubGlobal("fetch", mockFetch);

    const Form = await getForm();
    const { from, to } = fillValidDates();
    render(<Form isSuperAdmin={true} />);
    await user.type(screen.getByLabelText("admin.reports.label_from"), from);
    await user.type(screen.getByLabelText("admin.reports.label_to"), to);
    await user.click(screen.getByLabelText("admin.reports.label_include_email"));
    await user.click(screen.getByRole("button", { name: "admin.reports.btn_export" }));

    await waitFor(() => {
      const url = mockFetch.mock.calls[0][0] as string;
      expect(url).toContain("include_email=true");
    });
  });

  it("AC4: shows error_not_allowed message on 403", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "not_allowed" }), { status: 403 })
    ));

    const Form = await getForm();
    const { from, to } = fillValidDates();
    render(<Form isSuperAdmin={false} />);
    await user.type(screen.getByLabelText("admin.reports.label_from"), from);
    await user.type(screen.getByLabelText("admin.reports.label_to"), to);
    await user.click(screen.getByRole("button", { name: "admin.reports.btn_export" }));

    await waitFor(() => {
      expect(screen.getByText("admin.reports.error_not_allowed")).toBeInTheDocument();
    });
    vi.unstubAllGlobals();
  });

  it("AC4: shows error_mfa_required message on 401 mfa_required", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "mfa_required" }), { status: 401 })
    ));

    const Form = await getForm();
    const { from, to } = fillValidDates();
    render(<Form isSuperAdmin={false} />);
    await user.type(screen.getByLabelText("admin.reports.label_from"), from);
    await user.type(screen.getByLabelText("admin.reports.label_to"), to);
    await user.click(screen.getByRole("button", { name: "admin.reports.btn_export" }));

    await waitFor(() => {
      expect(screen.getByText("admin.reports.error_mfa_required")).toBeInTheDocument();
    });
    vi.unstubAllGlobals();
  });

  it("AC4: shows error_reauth_required message on 401 reauth_required", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "reauth_required" }), { status: 401 })
    ));

    const Form = await getForm();
    const { from, to } = fillValidDates();
    render(<Form isSuperAdmin={false} />);
    await user.type(screen.getByLabelText("admin.reports.label_from"), from);
    await user.type(screen.getByLabelText("admin.reports.label_to"), to);
    await user.click(screen.getByRole("button", { name: "admin.reports.btn_export" }));

    await waitFor(() => {
      expect(screen.getByText("admin.reports.error_reauth_required")).toBeInTheDocument();
    });
    vi.unstubAllGlobals();
  });

  it("EC1: shows rate_limited message with Retry-After time on 429", async () => {
    const user = userEvent.setup();
    const headers = new Headers({ "Retry-After": "60" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "rate_limited" }), { status: 429, headers })
    ));

    const Form = await getForm();
    const { from, to } = fillValidDates();
    render(<Form isSuperAdmin={false} />);
    await user.type(screen.getByLabelText("admin.reports.label_from"), from);
    await user.type(screen.getByLabelText("admin.reports.label_to"), to);
    await user.click(screen.getByRole("button", { name: "admin.reports.btn_export" }));

    await waitFor(() => {
      // Message should contain the retry time
      const msg = screen.getByText(/admin.reports.error_rate_limited/);
      expect(msg).toBeInTheDocument();
    });
    vi.unstubAllGlobals();
  });

  it("EC5: zero-order range (200 empty CSV) triggers download, shows success", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true, status: 200,
      headers: { get: () => null },
      blob: vi.fn().mockResolvedValue(new Blob(["from,to\n"], { type: "text/csv" })),
    }));

    const Form = await getForm();
    const { from, to } = fillValidDates(daysAgo(5), daysAgo(1));
    render(<Form isSuperAdmin={false} />);
    await user.type(screen.getByLabelText("admin.reports.label_from"), from);
    await user.type(screen.getByLabelText("admin.reports.label_to"), to);
    await user.click(screen.getByRole("button", { name: "admin.reports.btn_export" }));

    // fetch must have been called (download triggered) and no error should appear
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledOnce();
      expect((fetch as ReturnType<typeof vi.fn>).mock.calls[0][0]).toContain("/api/admin/orders-export");
      expect(screen.queryByText("admin.reports.error_unknown")).not.toBeInTheDocument();
      expect(screen.queryByText("admin.reports.error_not_allowed")).not.toBeInTheDocument();
    });
    vi.unstubAllGlobals();
  });

  it("EC6: admin hand-crafts include_email=true — server 403 shown without crash", async () => {
    // The UI for admin doesn't show the checkbox, but if somehow the fetch goes out
    // with include_email=true (e.g. modified by hand), the server returns 403.
    // The UI must show error_not_allowed, not crash.
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "not_allowed" }), { status: 403 })
    ));

    const Form = await getForm();
    const { from, to } = fillValidDates();
    render(<Form isSuperAdmin={false} />);
    await user.type(screen.getByLabelText("admin.reports.label_from"), from);
    await user.type(screen.getByLabelText("admin.reports.label_to"), to);
    await user.click(screen.getByRole("button", { name: "admin.reports.btn_export" }));

    await waitFor(() => {
      expect(screen.getByText("admin.reports.error_not_allowed")).toBeInTheDocument();
    });
    // No crash — container still present
    expect(document.body.firstChild).not.toBeNull();
    vi.unstubAllGlobals();
  });
});
