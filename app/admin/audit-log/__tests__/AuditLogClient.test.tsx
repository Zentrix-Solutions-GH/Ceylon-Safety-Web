// L-017: AuditLogClient component tests

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import * as React from "react";

// ─── Mocks ───────────────────────────────────────────────────────────────────

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
  notFound: vi.fn(),
}));

vi.mock("@/lib/config", () => ({
  publicConfig: { appUrl: "http://localhost:3000" },
  serverConfig: { supportEmail: "support@example.com" },
}));

const mockFetch = vi.fn();
globalThis.fetch = mockFetch;

// ─── Helpers ─────────────────────────────────────────────────────────────────

import type { AuditLogRow } from "@/lib/admin/audit-log";

function makeRow(overrides: Partial<AuditLogRow> = {}): AuditLogRow {
  return {
    id: 1,
    actorId: "u-001",
    actorName: "Alice Admin",
    action: "article.publish",
    entityType: "article",
    entityId: "art-001",
    before: null,
    after: null,
    createdAt: "2026-01-15T10:00:00Z",
    ...overrides,
  };
}

function makeOkResponse(rows: AuditLogRow[], nextCursor: string | null = null) {
  return Promise.resolve(
    new Response(JSON.stringify({ rows, nextCursor }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
  );
}

import AuditLogClient from "../AuditLogClient";

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("AuditLogClient — row expand/collapse", () => {
  it("clicking a row shows the before/after JSON section, clicking again hides it", async () => {
    const user = userEvent.setup();
    const row = makeRow({
      before: { status: "draft" },
      after: { status: "published" },
    });

    render(<AuditLogClient initialRows={[row]} initialNextCursor={null} />);

    // Before/after content not visible initially (expanded row not rendered)
    expect(screen.queryByText(/Before:/i)).not.toBeInTheDocument();

    // Click the row
    const tableRow = screen.getByText("Alice Admin").closest("tr")!;
    await user.click(tableRow);

    // Before/after labels now visible
    expect(screen.getByText(/^Before:/)).toBeInTheDocument();
    expect(screen.getByText(/^After:/)).toBeInTheDocument();

    // Click again — should collapse
    await user.click(tableRow);
    expect(screen.queryByText(/^Before:/)).not.toBeInTheDocument();
  });
});

describe("AuditLogClient — JSON truncation", () => {
  it("large JSON (>5000 chars) is truncated to 500 chars with 'Show more' toggle", async () => {
    const user = userEvent.setup();
    // Build a JSON object that serialises to >5000 chars
    const bigObj: Record<string, string> = {};
    for (let i = 0; i < 100; i++) {
      bigObj[`key_${i}`] = "x".repeat(60);
    }

    const row = makeRow({ before: bigObj, after: null });
    render(<AuditLogClient initialRows={[row]} initialNextCursor={null} />);

    // Expand the row
    const tableRow = screen.getByText("Alice Admin").closest("tr")!;
    await user.click(tableRow);

    // Show more button is visible
    const showMoreBtn = screen.getByRole("button", { name: /show more/i });
    expect(showMoreBtn).toBeInTheDocument();

    // The displayed text is truncated (contains the ellipsis)
    const preEl = document.querySelector("pre")!;
    expect(preEl.textContent).toMatch(/…$/);

    // Click Show more — full JSON shown, button changes to Show less
    await user.click(showMoreBtn);
    expect(screen.getByRole("button", { name: /show less/i })).toBeInTheDocument();
    expect(document.querySelector("pre")!.textContent).not.toMatch(/…$/);

    // Click Show less — collapses back
    await user.click(screen.getByRole("button", { name: /show less/i }));
    expect(screen.getByRole("button", { name: /show more/i })).toBeInTheDocument();
  });
});

describe("AuditLogClient — filter bar", () => {
  it("Apply triggers fetch with the correct query params", async () => {
    const user = userEvent.setup();
    mockFetch.mockResolvedValue(makeOkResponse([]));

    render(<AuditLogClient initialRows={[]} initialNextCursor={null} />);

    // Set actor filter
    const actorInput = screen.getByRole("textbox", { name: /filter by actor/i });
    await user.clear(actorInput);
    await user.type(actorInput, "u-999");

    // Click Apply
    const applyBtn = screen.getByRole("button", { name: /apply filters/i });
    await user.click(applyBtn);

    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));

    const calledUrl: string = mockFetch.mock.calls[0][0] as string;
    expect(calledUrl).toContain("actorId=u-999");
  });

  it("Apply with action filter includes action in query params", async () => {
    const user = userEvent.setup();
    mockFetch.mockResolvedValue(makeOkResponse([]));

    render(<AuditLogClient initialRows={[]} initialNextCursor={null} />);

    // Set action filter via select
    const actionSelect = screen.getByRole("combobox", { name: /filter by action/i });
    await user.selectOptions(actionSelect, "article.publish");

    const applyBtn = screen.getByRole("button", { name: /apply filters/i });
    await user.click(applyBtn);

    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));

    const calledUrl: string = mockFetch.mock.calls[0][0] as string;
    expect(calledUrl).toContain("action=article.publish");
  });
});

describe("AuditLogClient — clearFilters", () => {
  it("resets filter state and fetches without params", async () => {
    const user = userEvent.setup();
    mockFetch.mockResolvedValue(makeOkResponse([]));

    render(<AuditLogClient initialRows={[]} initialNextCursor={null} />);

    // Set actor filter
    const actorInput = screen.getByRole("textbox", { name: /filter by actor/i });
    await user.clear(actorInput);
    await user.type(actorInput, "u-123");

    // Clear filters
    const clearBtn = screen.getByRole("button", { name: /clear filters/i });
    await user.click(clearBtn);

    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));

    const calledUrl: string = mockFetch.mock.calls[0][0] as string;
    // After clear, actorId must NOT be present in the URL
    expect(calledUrl).not.toContain("actorId");

    // Input should be visually reset
    expect(actorInput).toHaveValue("");
  });
});

describe("AuditLogClient — loadMore", () => {
  it("Load more button appends next page of rows using cursor", async () => {
    const user = userEvent.setup();
    const page2Row = makeRow({ id: 2, actorName: "Bob Editor" });
    mockFetch.mockResolvedValue(makeOkResponse([page2Row], null));

    const page1Row = makeRow({ id: 1, actorName: "Alice Admin" });
    render(
      <AuditLogClient initialRows={[page1Row]} initialNextCursor="cursor-abc" />
    );

    // Load more button is visible (cursor set)
    const loadMoreBtn = screen.getByRole("button", { name: /load more/i });
    await user.click(loadMoreBtn);

    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));

    const calledUrl: string = mockFetch.mock.calls[0][0] as string;
    expect(calledUrl).toContain("cursor=cursor-abc");

    // Both rows now visible
    await waitFor(() => {
      expect(screen.getByText("Alice Admin")).toBeInTheDocument();
      expect(screen.getByText("Bob Editor")).toBeInTheDocument();
    });

    // No more Load more button (nextCursor returned as null)
    expect(screen.queryByRole("button", { name: /load more/i })).not.toBeInTheDocument();
  });
});

describe("AuditLogClient — JSON display is read-only", () => {
  it("before/after JSON is rendered in pre elements with no edit affordance", async () => {
    const user = userEvent.setup();
    const row = makeRow({
      before: { field: "old" },
      after: { field: "new" },
    });

    render(<AuditLogClient initialRows={[row]} initialNextCursor={null} />);

    const tableRow = screen.getByText("Alice Admin").closest("tr")!;
    await user.click(tableRow);

    // No form inputs inside the expanded detail row
    const expandedRow = tableRow.nextElementSibling!;
    const inputs = within(expandedRow as HTMLElement).queryAllByRole("textbox");
    expect(inputs).toHaveLength(0);

    // JSON displayed in pre elements (read-only)
    const pres = expandedRow.querySelectorAll("pre");
    expect(pres.length).toBeGreaterThanOrEqual(1);
  });
});

describe("AuditLogClient — PII redaction", () => {
  it("redacts password/token/secret-like keys, leaves other fields visible", async () => {
    const user = userEvent.setup();
    const row = makeRow({
      before: { password: "hunter2", apiKey: "sk-live-abc", email: "user@example.com" },
      after: null,
    });

    render(<AuditLogClient initialRows={[row]} initialNextCursor={null} />);

    const tableRow = screen.getByText("Alice Admin").closest("tr")!;
    await user.click(tableRow);

    const pre = document.querySelector("pre")!;
    expect(pre.textContent).toContain("[redacted]");
    expect(pre.textContent).not.toContain("hunter2");
    expect(pre.textContent).not.toContain("sk-live-abc");
    expect(pre.textContent).toContain("user@example.com");
  });
});
