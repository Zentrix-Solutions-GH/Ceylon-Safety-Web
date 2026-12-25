// L-018: /admin/email-logs page tests — role outcomes, filters, table, pagination, empty states
//
// Per-role enforcement at the data-layer level is tested in
// lib/admin/__tests__/email-logs.test.ts and the pgTAP file.
// These tests only verify what the page renders for each ok/error outcome.

import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as React from "react";
import { t } from "@/messages/en";

// ─── Mocks ───────────────────────────────────────────────────────────────────

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  notFound: vi.fn(),
}));

const mockListEmailLogs = vi.fn();
vi.mock("@/lib/admin/email-logs", () => ({
  listEmailLogs: (...args: unknown[]) => mockListEmailLogs(...args),
}));

vi.mock("@/lib/config", () => ({
  publicConfig: { appUrl: "http://localhost:3000" },
  serverConfig: { supportEmail: "support@example.com" },
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceRoleClient: vi.fn(),
}));

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeRow(overrides = {}) {
  return {
    id: 1,
    toEmail: "user@example.com",
    template: "receipt",
    relatedType: "order",
    relatedId: "ord-123",
    status: "sent" as const,
    error: null,
    createdAt: "2024-06-15T10:30:00.000Z",
    ...overrides,
  };
}

async function renderPage(searchParams: Record<string, string | string[]> = {}) {
  vi.resetModules();
  const { default: Page } = await import("../page");
  const result = await Page({ searchParams: Promise.resolve(searchParams) });
  return render(result as React.ReactElement);
}

// ─── Setup / teardown ────────────────────────────────────────────────────────

// Reset the data mock between every test so a resolved/rejected value from one
// test cannot bleed into the next when execution order changes.
beforeEach(() => {
  mockListEmailLogs.mockReset();
});

// Restore any vi.spyOn spies (e.g. the console.error spy in the catch-block
// tests) even when an assertion fails before the in-test restore line.
// vi.restoreAllMocks only touches spies; vi.mock() factory mocks are unaffected.
afterEach(() => {
  vi.restoreAllMocks();
});

// ─── Role outcomes ────────────────────────────────────────────────────────────

describe("Role outcomes", () => {
  it("super_admin: renders email logs table when ok", async () => {
    // Per-role enforcement tested in lib/admin/__tests__/email-logs.test.ts
    mockListEmailLogs.mockResolvedValue({
      ok: true,
      rows: [makeRow()],
      nextCursor: null,
    });
    await renderPage();
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("admin: renders email logs table when ok", async () => {
    // Per-role enforcement tested in lib/admin/__tests__/email-logs.test.ts
    mockListEmailLogs.mockResolvedValue({
      ok: true,
      rows: [makeRow()],
      nextCursor: null,
    });
    await renderPage();
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("editor (not_allowed): renders exact denial string, no table, no filter form", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: false, code: "not_allowed" });
    await renderPage();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    // Exact string from t("admin.emailLogs.error_not_allowed")
    expect(screen.getByText(t("admin.emailLogs.error_not_allowed"))).toBeInTheDocument();
  });

  it("signed-out (reauth_required): the data layer returns reauth_required for no session", async () => {
    // requireActiveAccount returns reauth_required for unauthenticated callers
    mockListEmailLogs.mockResolvedValue({ ok: false, code: "reauth_required" });
    await renderPage();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    // Shows the reauth sentence, not the denial sentence
    expect(screen.getByText(t("admin.load_error.reauth_required"))).toBeInTheDocument();
    expect(screen.queryByText(t("admin.emailLogs.error_not_allowed"))).not.toBeInTheDocument();
    // Has a link to sign-in
    const link = screen.getByRole("link", { name: t("admin.load_error.go_to_sign_in") });
    expect(link).toHaveAttribute("href", "/sign-in");
  });

  it("customer (not_allowed): renders denial message, no table", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: false, code: "not_allowed" });
    await renderPage();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText(t("admin.emailLogs.error_not_allowed"))).toBeInTheDocument();
  });

  it("mfa_required: shows mfa sentence and /admin/mfa link, not denial text", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: false, code: "mfa_required" });
    await renderPage();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText(t("admin.load_error.mfa_required"))).toBeInTheDocument();
    const link = screen.getByRole("link", { name: t("admin.load_error.go_to_mfa") });
    expect(link).toHaveAttribute("href", "/admin/mfa");
    expect(screen.queryByText(t("admin.emailLogs.error_not_allowed"))).not.toBeInTheDocument();
  });

  it("reauth_required: shows reauth sentence and /sign-in link, not denial text", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: false, code: "reauth_required" });
    await renderPage();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText(t("admin.load_error.reauth_required"))).toBeInTheDocument();
    const link = screen.getByRole("link", { name: t("admin.load_error.go_to_sign_in") });
    expect(link).toHaveAttribute("href", "/sign-in");
    expect(screen.queryByText(t("admin.emailLogs.error_not_allowed"))).not.toBeInTheDocument();
  });

  it("thrown Error: renders generic error; logs only error.name, never message or personal data", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const sensitiveEmail = "victim@example.com";
    const err = new Error(`Query failed for ${sensitiveEmail}`);
    err.name = "QueryError";
    mockListEmailLogs.mockRejectedValue(err);
    await renderPage();

    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText(t("admin.emailLogs.error_generic"))).toBeInTheDocument();

    // Collect every string logged across all calls and all arguments.
    const logged = spy.mock.calls
      .flatMap((call) => call.map((a) => (typeof a === "string" ? a : JSON.stringify(a))))
      .join(" ");

    expect(logged).toContain("[admin/email-logs]");
    expect(logged).toContain("QueryError"); // error.name is safe to log
    expect(logged).not.toContain(sensitiveEmail);
    expect(logged).not.toContain("Query failed"); // message text must not appear
  });

  it("thrown non-Error value: renders generic error; does not log the thrown string", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const sensitiveEmail = "victim2@example.com";
    mockListEmailLogs.mockRejectedValue(`Connection refused for ${sensitiveEmail}`);
    await renderPage();

    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText(t("admin.emailLogs.error_generic"))).toBeInTheDocument();

    const logged = spy.mock.calls
      .flatMap((call) => call.map((a) => (typeof a === "string" ? a : JSON.stringify(a))))
      .join(" ");

    expect(logged).toContain("[admin/email-logs]");
    expect(logged).not.toContain(sensitiveEmail);
    expect(logged).not.toContain("Connection refused");
  });

  it("validation_failed (array searchParams): renders generic error", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: false, code: "validation_failed" });
    await renderPage({ status: ["sent", "failed"] });
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText(t("admin.emailLogs.error_generic"))).toBeInTheDocument();
  });
});

// ─── Table content ────────────────────────────────────────────────────────────

describe("Table content", () => {
  it("renders rows in the order returned by listEmailLogs", async () => {
    const rows = [
      makeRow({ id: 1, toEmail: "first@example.com" }),
      makeRow({ id: 2, toEmail: "second@example.com" }),
    ];
    mockListEmailLogs.mockResolvedValue({ ok: true, rows, nextCursor: null });
    await renderPage();
    const emailCells = screen.getAllByRole("cell").filter((c) => c.textContent?.includes("@example.com"));
    expect(emailCells[0].textContent).toContain("first@");
    expect(emailCells[1].textContent).toContain("second@");
  });

  it("null relatedType and relatedId: related cell shows —", async () => {
    mockListEmailLogs.mockResolvedValue({
      ok: true,
      rows: [makeRow({ id: 1, relatedType: null, relatedId: null, error: "smtp_err" })],
      nextCursor: null,
    });
    const { container } = await renderPage();
    // The 4th cell (index 3) is the Related column
    const cells = container.querySelectorAll("tbody tr td");
    const relatedCell = cells[3];
    expect(relatedCell.textContent).toBe("—");
    // Error cell (index 5) is NOT "—" in this row
    const errorCell = cells[5];
    expect(errorCell.textContent).toBe("smtp_err");
  });

  it("null error: error cell shows —", async () => {
    mockListEmailLogs.mockResolvedValue({
      ok: true,
      rows: [makeRow({ id: 1, relatedType: "order", relatedId: "ord-1", error: null })],
      nextCursor: null,
    });
    const { container } = await renderPage();
    const cells = container.querySelectorAll("tbody tr td");
    // Related cell (index 3) is NOT "—"
    const relatedCell = cells[3];
    expect(relatedCell.textContent).not.toBe("—");
    // Error cell (index 5) IS "—"
    const errorCell = cells[5];
    expect(errorCell.textContent).toBe("—");
  });

  it("relatedType present but relatedId null: shows what exists, not —", async () => {
    mockListEmailLogs.mockResolvedValue({
      ok: true,
      rows: [makeRow({ id: 1, relatedType: "order", relatedId: null })],
      nextCursor: null,
    });
    const { container } = await renderPage();
    const cells = container.querySelectorAll("tbody tr td");
    const relatedCell = cells[3];
    // Should show something about "order", not hide it
    expect(relatedCell.textContent).not.toBe("—");
    expect(relatedCell.textContent).toMatch(/order/i);
  });

  it("relatedId present but relatedType null: shows what exists, not —", async () => {
    mockListEmailLogs.mockResolvedValue({
      ok: true,
      rows: [makeRow({ id: 1, relatedType: null, relatedId: "ord-999" })],
      nextCursor: null,
    });
    const { container } = await renderPage();
    const cells = container.querySelectorAll("tbody tr td");
    const relatedCell = cells[3];
    expect(relatedCell.textContent).not.toBe("—");
    expect(relatedCell.textContent).toContain("ord-999");
  });

  it("renders unknown template as raw value", async () => {
    mockListEmailLogs.mockResolvedValue({
      ok: true,
      rows: [makeRow({ template: "some_future_template_xyz" })],
      nextCursor: null,
    });
    await renderPage();
    expect(screen.getByText("some_future_template_xyz")).toBeInTheDocument();
  });

  it("failed status: status cell is visually distinct from sent", async () => {
    mockListEmailLogs.mockResolvedValue({
      ok: true,
      rows: [
        makeRow({ id: 1, status: "failed" }),
        makeRow({ id: 2, status: "sent" }),
      ],
      nextCursor: null,
    });
    const { container } = await renderPage();
    const rows = container.querySelectorAll("tbody tr");
    // Status cell is index 4
    const failedStatusCell = rows[0].querySelectorAll("td")[4];
    const sentStatusCell = rows[1].querySelectorAll("td")[4];
    expect(failedStatusCell.textContent).toMatch(/failed/i);
    // The failed cell must have a different class than the sent cell
    expect(failedStatusCell.className).not.toBe(sentStatusCell.className);
  });

  it("bounced status: status cell is visually distinct from sent", async () => {
    mockListEmailLogs.mockResolvedValue({
      ok: true,
      rows: [
        makeRow({ id: 1, status: "bounced" }),
        makeRow({ id: 2, status: "sent" }),
      ],
      nextCursor: null,
    });
    const { container } = await renderPage();
    const rows = container.querySelectorAll("tbody tr");
    const bouncedStatusCell = rows[0].querySelectorAll("td")[4];
    const sentStatusCell = rows[1].querySelectorAll("td")[4];
    expect(bouncedStatusCell.textContent).toMatch(/bounced/i);
    expect(bouncedStatusCell.className).not.toBe(sentStatusCell.className);
  });

  it("renders time in Asia/Colombo timezone for a known instant", async () => {
    // 2024-06-15T10:30:00.000Z => 16:00 Colombo (UTC+5:30)
    mockListEmailLogs.mockResolvedValue({
      ok: true,
      rows: [makeRow({ createdAt: "2024-06-15T10:30:00.000Z" })],
      nextCursor: null,
    });
    await renderPage();
    expect(document.body.textContent).toMatch(/16:00|4:00\s*PM/i);
  });

  it("does not render a resend button", async () => {
    mockListEmailLogs.mockResolvedValue({
      ok: true,
      rows: [makeRow()],
      nextCursor: null,
    });
    await renderPage();
    expect(screen.queryByRole("button", { name: /resend/i })).not.toBeInTheDocument();
  });

  it("column headers have scope=col", async () => {
    mockListEmailLogs.mockResolvedValue({
      ok: true,
      rows: [makeRow()],
      nextCursor: null,
    });
    await renderPage();
    const headers = screen.getAllByRole("columnheader");
    for (const th of headers) {
      expect(th).toHaveAttribute("scope", "col");
    }
  });
});

// ─── Filters ─────────────────────────────────────────────────────────────────

describe("Filters", () => {
  it("passes status and template strings to listEmailLogs", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: true, rows: [], nextCursor: null });
    await renderPage({ status: "failed", template: "receipt" });
    expect(mockListEmailLogs).toHaveBeenCalledWith(
      expect.objectContaining({ status: "failed", template: "receipt" })
    );
  });

  it("passes cursor string to listEmailLogs", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: true, rows: [], nextCursor: null });
    await renderPage({ cursor: "42" });
    expect(mockListEmailLogs).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: "42" })
    );
  });

  it("passes array searchParams through to listEmailLogs unchanged", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: false, code: "validation_failed" });
    await renderPage({ status: ["sent", "failed"] });
    expect(mockListEmailLogs).toHaveBeenCalledWith(
      expect.objectContaining({ status: ["sent", "failed"] })
    );
  });

  it("renders status and template selects preselected from URL", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: true, rows: [], nextCursor: null });
    await renderPage({ status: "failed", template: "receipt" });
    expect(screen.getByRole("combobox", { name: /status/i })).toHaveValue("failed");
    expect(screen.getByRole("combobox", { name: /template/i })).toHaveValue("receipt");
  });

  it("filter form uses GET method", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: true, rows: [], nextCursor: null });
    await renderPage();
    expect(document.querySelector("form")?.getAttribute("method")).toBe("get");
  });

  it("filter form has no cursor hidden input", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: true, rows: [], nextCursor: null });
    await renderPage({ cursor: "10" });
    expect(document.querySelector("form")?.querySelector('input[name="cursor"]')).toBeNull();
  });
});

// ─── Pagination ───────────────────────────────────────────────────────────────

describe("Pagination", () => {
  it("Older link exact href with both filters and cursor", async () => {
    mockListEmailLogs.mockResolvedValue({
      ok: true,
      rows: [makeRow()],
      nextCursor: 99,
    });
    await renderPage({ status: "sent", template: "receipt" });
    const olderLink = screen.getByRole("link", { name: /older/i });
    // Exact href: all three params present
    const href = olderLink.getAttribute("href") ?? "";
    const sp = new URLSearchParams(href.replace("/admin/email-logs?", ""));
    expect(sp.get("status")).toBe("sent");
    expect(sp.get("template")).toBe("receipt");
    expect(sp.get("cursor")).toBe("99");
  });

  it("does not show Older link when nextCursor is null", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: true, rows: [], nextCursor: null });
    await renderPage();
    expect(screen.queryByRole("link", { name: /older/i })).not.toBeInTheDocument();
  });

  it("Newest link exact href with both filters, no cursor", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: true, rows: [], nextCursor: null });
    await renderPage({ cursor: "42", status: "sent", template: "receipt" });
    const newestLink = screen.getByRole("link", { name: /newest/i });
    const href = newestLink.getAttribute("href") ?? "";
    const sp = new URLSearchParams(href.replace("/admin/email-logs?", "").replace("/admin/email-logs", ""));
    expect(sp.get("status")).toBe("sent");
    expect(sp.get("template")).toBe("receipt");
    expect(sp.get("cursor")).toBeNull();
  });

  it("does not show Newest link when no cursor in URL", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: true, rows: [], nextCursor: null });
    await renderPage();
    expect(screen.queryByRole("link", { name: /newest/i })).not.toBeInTheDocument();
  });

  it("middle page: both links render; Older uses nextCursor (450), Newest has no cursor", async () => {
    // status=failed, template=receipt, cursor=500 in URL; result has nextCursor=450
    mockListEmailLogs.mockResolvedValue({
      ok: true,
      rows: [makeRow()],
      nextCursor: 450,
    });
    await renderPage({ status: "failed", template: "receipt", cursor: "500" });

    // Both links must be present
    const olderLink = screen.getByRole("link", { name: /older/i });
    const newestLink = screen.getByRole("link", { name: /newest/i });

    // Older: exactly status=failed, template=receipt, cursor=450 (nextCursor, not 500)
    const olderSp = new URLSearchParams(
      (olderLink.getAttribute("href") ?? "").replace("/admin/email-logs?", "")
    );
    expect(olderSp.get("status")).toBe("failed");
    expect(olderSp.get("template")).toBe("receipt");
    expect(olderSp.get("cursor")).toBe("450");

    // Newest: exactly status=failed, template=receipt, no cursor
    const newestSp = new URLSearchParams(
      (newestLink.getAttribute("href") ?? "").replace("/admin/email-logs?", "").replace("/admin/email-logs", "")
    );
    expect(newestSp.get("status")).toBe("failed");
    expect(newestSp.get("template")).toBe("receipt");
    expect(newestSp.get("cursor")).toBeNull();
  });
});

// ─── Empty states ─────────────────────────────────────────────────────────────

describe("Empty states", () => {
  it("no filters, no rows: shows no-emails-yet message", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: true, rows: [], nextCursor: null });
    await renderPage();
    expect(screen.getByText(t("admin.emailLogs.empty_no_emails"))).toBeInTheDocument();
    expect(screen.queryByText(t("admin.emailLogs.empty_no_match"))).not.toBeInTheDocument();
  });

  it("filters set, no rows: shows no-match message", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: true, rows: [], nextCursor: null });
    await renderPage({ status: "failed" });
    expect(screen.getByText(t("admin.emailLogs.empty_no_match"))).toBeInTheDocument();
    expect(screen.queryByText(t("admin.emailLogs.empty_no_emails"))).not.toBeInTheDocument();
  });

  it("cursor set, no filters, no rows: shows no-older-emails message (not no-emails-yet)", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: true, rows: [], nextCursor: null });
    await renderPage({ cursor: "42" });
    expect(screen.getByText(t("admin.emailLogs.empty_no_older"))).toBeInTheDocument();
    expect(screen.queryByText(t("admin.emailLogs.empty_no_emails"))).not.toBeInTheDocument();
  });

  it("filter + cursor + empty rows: shows no-older message; Newest link renders with filter kept", async () => {
    mockListEmailLogs.mockResolvedValue({ ok: true, rows: [], nextCursor: null });
    await renderPage({ status: "failed", cursor: "200" });

    // "no older" takes priority over "no match" and "no emails yet"
    expect(screen.getByText(t("admin.emailLogs.empty_no_older"))).toBeInTheDocument();
    expect(screen.queryByText(t("admin.emailLogs.empty_no_match"))).not.toBeInTheDocument();
    expect(screen.queryByText(t("admin.emailLogs.empty_no_emails"))).not.toBeInTheDocument();

    // Newest link keeps the filter, strips the cursor — so the user has a way back
    const newestLink = screen.getByRole("link", { name: /newest/i });
    const sp = new URLSearchParams(
      (newestLink.getAttribute("href") ?? "").replace("/admin/email-logs?", "").replace("/admin/email-logs", "")
    );
    expect(sp.get("status")).toBe("failed");
    expect(sp.get("cursor")).toBeNull();
  });
});

// ─── Metadata ─────────────────────────────────────────────────────────────────

describe("Metadata", () => {
  it("page exports noindex robots metadata", async () => {
    vi.resetModules();
    const mod = await import("../page");
    expect(mod.metadata?.robots).toMatchObject({ index: false, follow: false });
  });
});
