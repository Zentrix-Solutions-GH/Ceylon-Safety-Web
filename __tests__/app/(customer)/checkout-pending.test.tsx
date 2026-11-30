// S-092: /checkout/pending stub page
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";

vi.mock("@/messages/en", () => ({
  t: (key: string, params?: Record<string, string>) => {
    if (params) return `${key}:${JSON.stringify(params)}`;
    return key;
  },
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href }, children),
}));

import CheckoutPendingPage from "@/app/(customer)/checkout/pending/page";

async function renderPage(order?: string) {
  const searchParams = Promise.resolve({ order });
  const element = await CheckoutPendingPage({ searchParams });
  return render(element as React.ReactElement);
}

describe("CheckoutPendingPage — pending/page.tsx", () => {
  it("renders the order UUID when a valid UUID is supplied", async () => {
    const uuid = "00000000-0000-4000-8000-000000000001";
    await renderPage(uuid);
    expect(screen.getByText(new RegExp(uuid))).toBeTruthy();
  });

  it("renders fallback '—' when order param is absent", async () => {
    await renderPage(undefined);
    expect(screen.getByText(/—/)).toBeTruthy();
  });

  it("renders fallback '—' when order param is not a valid UUID", async () => {
    await renderPage("not-a-uuid");
    expect(screen.getByText(/—/)).toBeTruthy();
  });

  it("renders a link to /purchases", async () => {
    await renderPage(undefined);
    expect(screen.getByRole("link", { name: /checkout\.pending\.purchases_link/i })).toBeTruthy();
  });
});
