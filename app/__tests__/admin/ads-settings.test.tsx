import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";

// AC1 (page-level guard): The AdminSettingsPage is an async Server Component.
// RTL/Vitest cannot render async Server Components — the requireStaff("ads.settings")
// guard on page.tsx is verified by reviewing the code and by the backend's
// requireStaff unit tests (lib/auth/__tests__/). The server action saveAdSettings
// also enforces the check independently (tested in S-112). This file tests
// AdsSettingsCard directly (the client component) which renders when permission is granted.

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

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("@/lib/settings/ads-save", () => ({
  saveAdSettings: vi.fn(),
}));

import { AdsSettingsCard } from "@/components/admin/settings/AdsSettingsCard";
import { saveAdSettings } from "@/lib/settings/ads-save";
import { en } from "@/messages/en";

const defaultSettings = {
  adsEnabled: false,
  clientId: null,
  slotLeft: null,
  slotRight: null,
  slotInArticle: null,
};

describe("AC2: Fields rendered", () => {
  it("renders heading", () => {
    render(<AdsSettingsCard settings={defaultSettings} adsTxtStatus="match" />);
    expect(screen.getByText("Advertising")).toBeDefined();
  });

  it("renders client id field", () => {
    render(<AdsSettingsCard settings={defaultSettings} adsTxtStatus="match" />);
    expect(screen.getByLabelText("Client ID")).toBeDefined();
  });

  it("renders left slot id field", () => {
    render(<AdsSettingsCard settings={defaultSettings} adsTxtStatus="match" />);
    expect(screen.getByLabelText("Left sidebar slot ID")).toBeDefined();
  });

  it("renders right slot id field", () => {
    render(<AdsSettingsCard settings={defaultSettings} adsTxtStatus="match" />);
    expect(screen.getByLabelText("Right sidebar slot ID")).toBeDefined();
  });

  it("renders toggle with help text", () => {
    render(<AdsSettingsCard settings={defaultSettings} adsTxtStatus="match" />);
    expect(screen.getByText("Google ads on")).toBeDefined();
    expect(screen.getByText(/Turning this off disables all Google ads/)).toBeDefined();
    expect(screen.getByText(/verification tag and ads\.txt are always served/)).toBeDefined();
  });
});

describe("AC6: No in-article slot field", () => {
  it("does NOT render in-article slot field", () => {
    render(<AdsSettingsCard settings={defaultSettings} adsTxtStatus="match" />);
    expect(screen.queryByText(/in-article/i)).toBeNull();
    expect(screen.queryByText(/in article/i)).toBeNull();
    expect(screen.queryByLabelText(/in.article/i)).toBeNull();
  });
});

describe("AC8: Pre-fills current values", () => {
  it("pre-fills client id", () => {
    const prefilledSettings = {
      adsEnabled: true,
      clientId: "ca-pub-1234567890",
      slotLeft: "slot-left-123",
      slotRight: "slot-right-456",
      slotInArticle: null,
    };
    render(<AdsSettingsCard settings={prefilledSettings} adsTxtStatus="match" />);
    const input = screen.getByLabelText("Client ID") as HTMLInputElement;
    expect(input.value).toBe("ca-pub-1234567890");
    const slotLeftInput = screen.getByLabelText("Left sidebar slot ID") as HTMLInputElement;
    expect(slotLeftInput.value).toBe("slot-left-123");
    const slotRightInput = screen.getByLabelText("Right sidebar slot ID") as HTMLInputElement;
    expect(slotRightInput.value).toBe("slot-right-456");
  });

  it("pre-fills toggle to true when adsEnabled is true", () => {
    const settings = { ...defaultSettings, adsEnabled: true, clientId: "ca-pub-1234567890" };
    render(<AdsSettingsCard settings={settings} adsTxtStatus="match" />);
    const toggle = screen.getByRole("checkbox") as HTMLInputElement;
    expect(toggle.checked).toBe(true);
  });

  it("pre-fills toggle to false when adsEnabled is false", () => {
    render(<AdsSettingsCard settings={defaultSettings} adsTxtStatus="match" />);
    const toggle = screen.getByRole("checkbox") as HTMLInputElement;
    expect(toggle.checked).toBe(false);
  });
});

describe("AC3: Save calls saveAdSettings", () => {
  beforeEach(() => {
    vi.mocked(saveAdSettings).mockReset();
  });

  it("calls saveAdSettings on save button click", async () => {
    vi.mocked(saveAdSettings).mockResolvedValue({ ok: true });
    render(<AdsSettingsCard settings={defaultSettings} adsTxtStatus="match" />);
    fireEvent.click(screen.getByText("Save advertising settings"));
    await waitFor(() => {
      expect(saveAdSettings).toHaveBeenCalledOnce();
      expect(saveAdSettings).toHaveBeenCalledWith({
        adsEnabled: false,
        clientId: null,
        slotLeft: null,
        slotRight: null,
      });
    });
  });

  it("shows error when validation_failed with clientId field", async () => {
    vi.mocked(saveAdSettings).mockResolvedValue({
      ok: false,
      code: "validation_failed",
      field: "clientId",
      reason: "Client ID is required",
    });
    const settings = { ...defaultSettings, adsEnabled: true };
    render(<AdsSettingsCard settings={settings} adsTxtStatus="match" />);
    fireEvent.click(screen.getByText("Save advertising settings"));
    await waitFor(() => {
      const alert = screen.getByRole("alert");
      expect(alert).toBeDefined();
      expect(alert.textContent).toContain("Client ID is required");
    });
  });
});

// EC2 (last write wins, no version check): intentionally not tested in unit tests.
// Concurrent saves are possible by design in v1 — no optimistic locking. The
// behaviour is correct (last save wins) and requires an integration/e2e test
// to verify properly.

describe("EC1: Toggle snap-back on clientId validation_failed", () => {
  beforeEach(() => {
    vi.mocked(saveAdSettings).mockReset();
  });

  it("snaps toggle back to off when user enables toggle then server returns validation_failed on clientId", async () => {
    vi.mocked(saveAdSettings).mockResolvedValue({
      ok: false,
      code: "validation_failed",
      field: "clientId",
      reason: "Client ID is required",
    });
    // Start with adsEnabled: false (default state)
    render(<AdsSettingsCard settings={defaultSettings} adsTxtStatus="match" />);
    const toggle = screen.getByRole("checkbox") as HTMLInputElement;
    // User flips the toggle ON
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    expect(toggle.checked).toBe(true);
    // User clicks save
    fireEvent.click(screen.getByText("Save advertising settings"));
    // Toggle should snap back to off
    await waitFor(() => {
      expect(toggle.checked).toBe(false);
    });
  });
});

describe("EC3: reauth_required", () => {
  beforeEach(() => {
    vi.mocked(saveAdSettings).mockReset();
  });

  it("shows reauth_required error message", async () => {
    vi.mocked(saveAdSettings).mockResolvedValue({ ok: false, code: "reauth_required" } as never);
    render(<AdsSettingsCard settings={defaultSettings} adsTxtStatus="match" />);
    fireEvent.click(screen.getByText("Save advertising settings"));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeDefined();
      expect(screen.getByText(en["admin.ads.error.reauth_required"])).toBeDefined();
    });
  });
});

describe("EC4: Network failure", () => {
  beforeEach(() => {
    vi.mocked(saveAdSettings).mockReset();
  });

  it("shows network error on throw, keeps typed values", async () => {
    vi.mocked(saveAdSettings).mockRejectedValue(new Error("Network error"));
    const settings = { ...defaultSettings, clientId: "ca-pub-999" };
    render(<AdsSettingsCard settings={settings} adsTxtStatus="match" />);
    fireEvent.click(screen.getByText("Save advertising settings"));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeDefined();
      expect(screen.getByText(en["admin.ads.error.network"])).toBeDefined();
    });
    // Typed value is kept
    const input = screen.getByLabelText("Client ID") as HTMLInputElement;
    expect(input.value).toBe("ca-pub-999");
  });
});

describe("AC5: Shows no-self-click help text", () => {
  it("renders no self-click help text", () => {
    render(<AdsSettingsCard settings={defaultSettings} adsTxtStatus="match" />);
    expect(screen.getByText(/Never click our own ads/)).toBeDefined();
  });
});
