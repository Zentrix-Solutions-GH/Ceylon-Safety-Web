import { render } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import React from "react";
import { axe, toHaveNoViolations } from "jest-axe";

expect.extend(toHaveNoViolations);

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

describe("AC7: Accessibility", () => {
  it("has no serious axe violations", async () => {
    const { container } = render(
      <AdsSettingsCard settings={defaultSettings} adsTxtStatus="match" />
    );
    const results = await axe(container, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] },
    });
    expect(results).toHaveNoViolations();
  });
});
