import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";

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

// Mock only the save action — do NOT mock SiteSettingsCard so the real component is tested
vi.mock("@/app/admin/settings/actions", () => ({
  saveSettingsGroup: vi.fn(),
}));

import { SiteSettingsCard } from "@/components/admin/settings/SiteSettingsCard";
import { saveSettingsGroup } from "@/app/admin/settings/actions";

beforeEach(() => {
  vi.mocked(saveSettingsGroup).mockReset();
});

// ─── AC3: version_conflict ────────────────────────────────────────────────────

describe("AC3: version_conflict save error", () => {
  it("shows version_conflict message after save returns version_conflict", async () => {
    vi.mocked(saveSettingsGroup).mockResolvedValue({
      ok: false,
      code: "version_conflict",
    });
    render(
      <SiteSettingsCard values={{}} updatedAt={null} lastChangedBy={null} />
    );
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => {
      expect(
        screen.getByText(
          "Someone else changed this while you were editing. Reload to see their changes. Your text is kept."
        )
      ).toBeDefined();
    });
  });
});

describe("AC3: validation_failed shows error on field", () => {
  it("shows error near bulk_contact_phone field when validation_failed returned", async () => {
    vi.mocked(saveSettingsGroup).mockResolvedValue({
      ok: false,
      code: "validation_failed",
      field: "bulk_contact_phone",
      reason: "invalid format",
    });
    render(
      <SiteSettingsCard
        values={{ bulk_contact_phone: "bad!" }}
        updatedAt={null}
        lastChangedBy={null}
      />
    );
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => {
      expect(screen.getByLabelText(/bulk contact phone/i)).toBeDefined();
      expect(screen.getByRole("alert")).toBeDefined();
    });
  });
});

// ─── EC1: not_allowed on save ─────────────────────────────────────────────────

describe("EC1: not_allowed on save", () => {
  it("shows error state and keeps user text visible when save returns not_allowed", async () => {
    vi.mocked(saveSettingsGroup).mockResolvedValue({
      ok: false,
      code: "not_allowed",
    });
    render(
      <SiteSettingsCard
        values={{ bulk_contact_note: "my typed text" }}
        updatedAt={null}
        lastChangedBy={null}
      />
    );
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => {
      expect(screen.getByText("You do not have permission to do this.")).toBeDefined();
      expect(screen.getByDisplayValue("my typed text")).toBeDefined();
    });
  });
});

// ─── EC3: unknown error keeps typed text ─────────────────────────────────────

describe("EC3: unknown error keeps typed text", () => {
  it("keeps typed text in field after unknown save error", async () => {
    vi.mocked(saveSettingsGroup).mockResolvedValue({
      ok: false,
      code: "unknown" as never,
    });
    render(
      <SiteSettingsCard
        values={{ bulk_contact_note: "typed content" }}
        updatedAt={null}
        lastChangedBy={null}
      />
    );
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => {
      expect(screen.getByDisplayValue("typed content")).toBeDefined();
    });
  });
});

// ─── EC4: empty bulk_contact_phone is allowed ─────────────────────────────────

describe("EC4: empty bulk_contact_phone is not an error", () => {
  it("shows no validation error when bulk_contact_phone is empty", () => {
    render(
      <SiteSettingsCard
        values={{ bulk_contact_phone: "" }}
        updatedAt={null}
        lastChangedBy={null}
      />
    );
    expect(screen.queryByRole("alert")).toBeNull();
    const phoneField = screen.getByLabelText(/bulk contact phone/i);
    expect((phoneField as HTMLInputElement).value).toBe("");
  });
});
