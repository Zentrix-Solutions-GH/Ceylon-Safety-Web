// L-022: "has access, not right now" must offer a way forward on every admin page.
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";

const load = vi.fn();

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (to: string) => { throw new Error(`REDIRECT:${to}`); },
  usePathname: () => "/admin",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/auth/server", () => ({
  requireStaff: load,
  getCurrentUser: async () => ({ id: "u1", email: "staff@example.test", claimedRole: "admin" }),
}));
vi.mock("@/lib/admin/actions/orders", () => ({ getOrdersList: load, getOrderDetail: load }));
vi.mock("@/lib/admin/actions/bank-transfers", () => ({ getBankTransferQueue: load, getBankTransferDetail: load }));
vi.mock("@/lib/admin/actions/download-requests", () => ({ getDownloadRequestQueue: load }));
vi.mock("@/lib/admin/list-users", () => ({ listUsers: load }));
vi.mock("@/lib/admin/actions/settings", () => ({ loadSettingsGroups: load }));
vi.mock("@/lib/settings/ads", () => ({ getAdSettings: vi.fn() }));
vi.mock("@/lib/settings/ads-txt", () => ({ adsTxtMatchesClientId: vi.fn() }));
// The page bodies are not under test here
vi.mock("@/app/admin/orders/OrdersListClient", () => ({ default: () => null }));
vi.mock("@/app/admin/orders/[id]/OrderDetailClient", () => ({ default: () => null }));
vi.mock("@/app/admin/bank-transfers/BankTransfersListClient", () => ({ default: () => null }));
vi.mock("@/app/admin/bank-transfers/[id]/BankTransferDetailClient", () => ({ default: () => null }));
vi.mock("@/app/admin/download-requests/DownloadRequestsClient", () => ({ default: () => null }));
vi.mock("@/components/admin/UsersListClient", () => ({ default: () => null }));
vi.mock("@/components/admin/reports/reports-export-form", () => ({ default: () => null }));
vi.mock("@/components/admin/settings/SiteSettingsCard", () => ({ SiteSettingsCard: () => null }));
vi.mock("@/components/admin/settings/ContactSettingsCard", () => ({ ContactSettingsCard: () => null }));
vi.mock("@/components/admin/settings/BusinessSettingsCard", () => ({ BusinessSettingsCard: () => null }));
vi.mock("@/components/admin/settings/AnalyticsSettingsCard", () => ({ AnalyticsSettingsCard: () => null }));
vi.mock("@/components/admin/settings/AdsSettingsCard", () => ({ AdsSettingsCard: () => null }));

type Page = (props: object) => Promise<ReactElement>;
const PAGES: [string, () => Promise<{ default: unknown }>][] = [
  ["/admin/orders", () => import("@/app/admin/orders/page")],
  ["/admin/orders/o1", () => import("@/app/admin/orders/[id]/page")],
  ["/admin/bank-transfers", () => import("@/app/admin/bank-transfers/page")],
  ["/admin/bank-transfers/o1", () => import("@/app/admin/bank-transfers/[id]/page")],
  ["/admin/download-requests", () => import("@/app/admin/download-requests/page")],
  ["/admin/reports", () => import("@/app/admin/reports/page")],
  ["/admin/users", () => import("@/app/admin/users/page")],
  ["/admin/settings", () => import("@/app/admin/settings/page")],
];

async function open(importPage: () => Promise<{ default: unknown }>, code: string) {
  load.mockResolvedValue({ ok: false, code });
  const Page = (await importPage()).default as Page;
  render(await Page({ params: Promise.resolve({ id: "o1" }), searchParams: Promise.resolve({}) }));
}

describe.each(PAGES)("%s", (path, importPage) => {
  beforeEach(() => load.mockReset());

  it("offers sign-in when the 12-hour window has passed", async () => {
    await open(importPage, "reauth_required");
    expect(screen.getByRole("link", { name: "Go to sign in" })).toHaveAttribute(
      "href",
      `/sign-in?next=${encodeURIComponent(path)}`
    );
  });

  it("offers the authenticator page when a code is needed", async () => {
    await open(importPage, "mfa_required");
    expect(screen.getByRole("link", { name: "Enter your code" })).toHaveAttribute("href", "/admin/mfa");
  });

  it("still denies a person without the permission", async () => {
    await expect(open(importPage, "not_allowed")).rejects.toThrow(/NOT_FOUND|REDIRECT:\/admin$/);
  });
});
