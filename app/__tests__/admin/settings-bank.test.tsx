import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

vi.mock("@/app/admin/settings/actions", () => ({
  saveSettingsGroup: vi.fn(),
}));

import { saveSettingsGroup } from "@/app/admin/settings/actions";
import { BusinessSettingsCard } from "@/components/admin/settings/BusinessSettingsCard";

// ─── AC4: mfa_required shows TOTP field (progressive disclosure) ─────────────

describe("AC4: mfa_required shows TOTP input", () => {
  beforeEach(() => {
    vi.mocked(saveSettingsGroup).mockReset();
  });

  it("does NOT show TOTP code input before save", () => {
    render(
      <BusinessSettingsCard
        values={{ bank_account_details: "HSBC 1234" }}
        updatedAt={null}
        lastChangedBy={null}
      />
    );
    expect(screen.queryByLabelText(/authenticator code/i)).toBeNull();
  });

  it("shows TOTP code input after save returns mfa_required", async () => {
    vi.mocked(saveSettingsGroup).mockResolvedValue({
      ok: false,
      code: "mfa_required",
    });
    render(
      <BusinessSettingsCard
        values={{ bank_account_details: "HSBC 1234" }}
        updatedAt={null}
        lastChangedBy={null}
      />
    );
    const saveBtn = screen.getByRole("button", { name: /save/i });
    await userEvent.click(saveBtn);
    await waitFor(() => {
      expect(screen.getByLabelText(/authenticator code/i)).toBeDefined();
    });
  });

  it("shows mfa_required guidance message after save returns mfa_required", async () => {
    vi.mocked(saveSettingsGroup).mockResolvedValue({
      ok: false,
      code: "mfa_required",
    });
    render(
      <BusinessSettingsCard
        values={{ bank_account_details: "HSBC 1234" }}
        updatedAt={null}
        lastChangedBy={null}
      />
    );
    const saveBtn = screen.getByRole("button", { name: /save/i });
    await userEvent.click(saveBtn);
    await waitFor(() => {
      expect(
        screen.getByText("Enter the code from your authenticator app.")
      ).toBeDefined();
    });
  });
});

// ─── EC2: bank order pending error shown ──────────────────────────────────────

describe("EC2: bank order pending error", () => {
  beforeEach(() => {
    vi.mocked(saveSettingsGroup).mockReset();
  });

  it("shows bank order pending error near bank_account_details field", async () => {
    vi.mocked(saveSettingsGroup).mockResolvedValue({
      ok: false,
      code: "validation_failed",
      field: "bank_account_details",
      reason: "bank_order_pending",
    });
    render(
      <BusinessSettingsCard
        values={{ bank_account_details: "HSBC 1234" }}
        updatedAt={null}
        lastChangedBy={null}
      />
    );
    const saveBtn = screen.getByRole("button", { name: /save/i });
    await userEvent.click(saveBtn);
    await waitFor(() => {
      // The specific error message for bank_order_pending should appear
      expect(
        screen.getByText(
          "A bank transfer is pending — bank details cannot be changed now."
        )
      ).toBeDefined();
    });
  });
});
