import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";

// jsdom matchMedia stub
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/lib/admin/actions/settings", () => ({
  loadSettingsGroups: vi.fn(),
}));
vi.mock("@/app/admin/settings/actions", () => ({
  saveSettingsGroup: vi.fn(),
}));
vi.mock("@/lib/auth/server", () => ({
  requireStaff: vi.fn().mockResolvedValue({ ok: false, code: "not_allowed" }),
}));
vi.mock("@/lib/settings/ads", () => ({
  getAdSettings: vi.fn().mockResolvedValue({
    adsEnabled: false,
    clientId: null,
    slotLeft: null,
    slotRight: null,
    slotInArticle: null,
  }),
}));
vi.mock("@/lib/settings/ads-txt", () => ({
  adsTxtMatchesClientId: vi.fn().mockReturnValue("match"),
}));
vi.mock("@/components/admin/settings/AdsSettingsCard", () => ({
  AdsSettingsCard: () => <h2>Advertising</h2>,
}));

// Stub child card components for page-level tests
vi.mock("@/components/admin/settings/SiteSettingsCard", () => ({
  SiteSettingsCard: ({ lastChangedBy, updatedAt }: { lastChangedBy?: string | null; updatedAt?: string | null }) => (
    <div>
      <h2>Site Settings</h2>
      {lastChangedBy && <span>{lastChangedBy}</span>}
      {updatedAt && <span>{new Date(updatedAt).toLocaleDateString()}</span>}
    </div>
  ),
}));
vi.mock("@/components/admin/settings/ContactSettingsCard", () => ({
  ContactSettingsCard: () => <h2>Contact Settings</h2>,
}));
vi.mock("@/components/admin/settings/BusinessSettingsCard", () => ({
  BusinessSettingsCard: () => <h2>Business Settings</h2>,
}));
vi.mock("@/components/admin/settings/AnalyticsSettingsCard", () => ({
  AnalyticsSettingsCard: () => <h2>Analytics Settings</h2>,
}));

import AdminSettingsPage from "@/app/admin/settings/page";
import { loadSettingsGroups } from "@/lib/admin/actions/settings";
import { notFound } from "next/navigation";

// ─── AC1: Admin role sees only Site card ─────────────────────────────────────

describe("AC1: Admin sees only Site card", () => {
  beforeEach(() => {
    vi.mocked(notFound).mockClear();
    vi.mocked(loadSettingsGroups).mockReset();
  });

  it("renders Site card heading when only site group is returned", async () => {
    vi.mocked(loadSettingsGroups).mockResolvedValue({
      ok: true,
      groups: [{ group: "site", values: {}, updatedAt: null, lastChangedBy: null }],
    });
    const jsx = await AdminSettingsPage();
    render(jsx);
    expect(screen.getByText("Site Settings")).toBeDefined();
  });

  it("does NOT render Contact/Business/Analytics headings when only site group returned", async () => {
    vi.mocked(loadSettingsGroups).mockResolvedValue({
      ok: true,
      groups: [{ group: "site", values: {}, updatedAt: null, lastChangedBy: null }],
    });
    const jsx = await AdminSettingsPage();
    render(jsx);
    expect(screen.queryByText("Contact Settings")).toBeNull();
    expect(screen.queryByText("Business Settings")).toBeNull();
    expect(screen.queryByText("Analytics Settings")).toBeNull();
  });
});

// ─── AC2: Super Admin sees all 4 cards ───────────────────────────────────────

describe("AC2: Super Admin sees all 4 cards", () => {
  beforeEach(() => {
    vi.mocked(notFound).mockClear();
    vi.mocked(loadSettingsGroups).mockReset();
  });

  it("renders all 4 card headings when all groups are returned", async () => {
    vi.mocked(loadSettingsGroups).mockResolvedValue({
      ok: true,
      groups: [
        { group: "site", values: {}, updatedAt: null, lastChangedBy: null },
        { group: "contact", values: {}, updatedAt: null, lastChangedBy: null },
        { group: "business", values: {}, updatedAt: null, lastChangedBy: null },
        { group: "analytics", values: {}, updatedAt: null, lastChangedBy: null },
      ],
    });
    const jsx = await AdminSettingsPage();
    render(jsx);
    expect(screen.getByText("Site Settings")).toBeDefined();
    expect(screen.getByText("Contact Settings")).toBeDefined();
    expect(screen.getByText("Business Settings")).toBeDefined();
    expect(screen.getByText("Analytics Settings")).toBeDefined();
  });
});

// AC3, EC1, EC3, EC4 card-level interaction tests live in settings-cards.test.tsx
// (separate file so they import the real SiteSettingsCard, not the stub defined above)

// ─── AC5: Last changed by shown ───────────────────────────────────────────────

describe("AC5: last changed by", () => {
  beforeEach(() => {
    vi.mocked(loadSettingsGroups).mockReset();
    vi.mocked(notFound).mockClear();
  });

  it("shows lastChangedBy name and date in the Site card", async () => {
    vi.mocked(loadSettingsGroups).mockResolvedValue({
      ok: true,
      groups: [
        {
          group: "site",
          values: {},
          updatedAt: "2026-01-15T10:00:00Z",
          lastChangedBy: "Alice Chen",
        },
      ],
    });
    const jsx = await AdminSettingsPage();
    render(jsx);
    expect(screen.getByText("Alice Chen")).toBeDefined();
    // Date should appear in some localised form — use queryAll to handle multiple matches
    expect(screen.queryAllByText(/2026|Jan|15/).length).toBeGreaterThan(0);
  });

  it("shows Support as lastChangedBy when backend returns 'Support'", async () => {
    vi.mocked(loadSettingsGroups).mockResolvedValue({
      ok: true,
      groups: [
        {
          group: "site",
          values: {},
          updatedAt: "2026-01-15T10:00:00Z",
          lastChangedBy: "Support",
        },
      ],
    });
    const jsx = await AdminSettingsPage();
    render(jsx);
    expect(screen.getByText("Support")).toBeDefined();
  });
});

// ─── AC6: Shop rules / Account rules are read-only ───────────────────────────

describe("AC6: shop rules and account rules read-only", () => {
  beforeEach(() => {
    vi.mocked(loadSettingsGroups).mockReset();
    vi.mocked(notFound).mockClear();
  });

  it("renders 'Shop rules' text", async () => {
    vi.mocked(loadSettingsGroups).mockResolvedValue({
      ok: true,
      groups: [{ group: "site", values: {}, updatedAt: null, lastChangedBy: null }],
    });
    const jsx = await AdminSettingsPage();
    render(jsx);
    expect(screen.getByText("Shop rules")).toBeDefined();
  });

  it("does not render an edit button alongside Shop rules", async () => {
    vi.mocked(loadSettingsGroups).mockResolvedValue({
      ok: true,
      groups: [{ group: "site", values: {}, updatedAt: null, lastChangedBy: null }],
    });
    const jsx = await AdminSettingsPage();
    render(jsx);
    const buttons = screen.queryAllByRole("button");
    for (const btn of buttons) {
      const label = btn.textContent ?? "";
      expect(label).not.toMatch(/edit shop rules|edit account rules/i);
    }
  });
});

// ─── AC7: not_allowed returns notFound ───────────────────────────────────────

describe("AC7: not_allowed gate", () => {
  beforeEach(() => {
    vi.mocked(notFound).mockClear();
    vi.mocked(loadSettingsGroups).mockReset();
  });

  it("calls notFound() when loadSettingsGroups returns not_allowed", async () => {
    vi.mocked(loadSettingsGroups).mockResolvedValue({
      ok: false,
      code: "not_allowed",
    });
    await AdminSettingsPage().catch(() => {});
    expect(vi.mocked(notFound)).toHaveBeenCalledOnce();
  });

  it("renders a friendly message (not an error boundary throw) on unknown/rate-limited load failure", async () => {
    vi.mocked(loadSettingsGroups).mockResolvedValue({
      ok: false,
      code: "unknown",
    });
    const ui = await AdminSettingsPage();
    render(ui);
    expect(screen.getByText("Something went wrong. Please try again.")).toBeDefined();
    expect(vi.mocked(notFound)).not.toHaveBeenCalled();
  });
});

// EC1, EC3, EC4 live in settings-cards.test.tsx
