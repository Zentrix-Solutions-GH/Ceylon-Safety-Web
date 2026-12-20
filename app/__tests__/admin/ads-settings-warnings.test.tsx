import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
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

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("@/lib/settings/ads-save", () => ({
  saveAdSettings: vi.fn(),
}));

import { AdsSettingsCard } from "@/components/admin/settings/AdsSettingsCard";

const defaultSettings = {
  adsEnabled: false,
  clientId: null,
  slotLeft: null,
  slotRight: null,
  slotInArticle: null,
};

describe("AC4: Warnings", () => {
  it("shows client_id_missing warning when clientId is null and adsEnabled is true", () => {
    const settings = { ...defaultSettings, adsEnabled: true, clientId: null };
    render(<AdsSettingsCard settings={settings} adsTxtStatus="match" />);
    expect(screen.getByText(/Enter a valid client ID/)).toBeDefined();
  });

  it("shows client_id_format warning when clientId is malformed", () => {
    const settings = { ...defaultSettings, clientId: "not-valid" };
    render(<AdsSettingsCard settings={settings} adsTxtStatus="match" />);
    expect(screen.getByText(/Client ID must start with ca-pub-/)).toBeDefined();
  });

  it("shows ads_txt_mismatch warning when adsTxtStatus is mismatch", () => {
    const settings = { ...defaultSettings, clientId: "ca-pub-123456" };
    render(<AdsSettingsCard settings={settings} adsTxtStatus="mismatch" />);
    expect(screen.getByText(/ads.txt does not contain your client ID/)).toBeDefined();
  });

  it("shows ads_txt_empty warning when adsTxtStatus is file-empty", () => {
    const settings = { ...defaultSettings, clientId: "ca-pub-123456" };
    render(<AdsSettingsCard settings={settings} adsTxtStatus="file-empty" />);
    expect(screen.getByText(/ads.txt is empty/)).toBeDefined();
  });

  it("does NOT show ads_txt warnings when adsTxtStatus is match", () => {
    const settings = { ...defaultSettings, clientId: "ca-pub-123456" };
    render(<AdsSettingsCard settings={settings} adsTxtStatus="match" />);
    expect(screen.queryByText(/ads.txt does not contain/)).toBeNull();
    expect(screen.queryByText(/ads.txt is empty/)).toBeNull();
  });
});

describe("AD_CLIENT_RE client/server parity", () => {
  it("matches valid ca-pub- IDs", () => {
    render(<AdsSettingsCard settings={{ ...defaultSettings, adsEnabled: true, clientId: "ca-pub-1234567890" }} adsTxtStatus="match" />);
    // No malformed warning should show
    expect(screen.queryByText(/must start with ca-pub-|must be a valid AdSense/i)).toBeNull();
  });

  it("rejects IDs without ca-pub- prefix", () => {
    render(<AdsSettingsCard settings={{ ...defaultSettings, adsEnabled: true, clientId: "pub-1234" }} adsTxtStatus="match" />);
    // Malformed warning should show
    expect(screen.getByText(/must start with ca-pub-|must be a valid AdSense/i)).toBeDefined();
  });
});
