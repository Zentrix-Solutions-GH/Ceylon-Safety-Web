// L-022: "has access, not right now" must offer a way forward on every admin page.
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";

const load = vi.fn();
const ID = "11111111-1111-4111-8111-111111111111";

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (to: string) => { throw new Error(`REDIRECT:${to}`); },
  usePathname: () => "/admin",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/config", () => ({ publicConfig: {}, serverConfig: {} }));
vi.mock("@/lib/auth/server", () => ({
  requireStaff: load,
  getCurrentUser: async () => ({ id: "u1", email: "staff@example.test", claimedRole: "admin" }),
}));
vi.mock("@/lib/admin/actions/orders", () => ({ getOrdersList: load, getOrderDetail: load }));
vi.mock("@/lib/admin/actions/bank-transfers", () => ({ getBankTransferQueue: load, getBankTransferDetail: load }));
vi.mock("@/lib/admin/actions/download-requests", () => ({ getDownloadRequestQueue: load }));
vi.mock("@/lib/admin/list-users", () => ({ listUsers: load }));
vi.mock("@/lib/admin/actions/settings", () => ({ loadSettingsGroups: load }));
vi.mock("@/lib/admin/actions/documents", () => ({ listDocuments: load, getDocument: load }));
vi.mock("@/lib/authors/actions/listAuthors", () => ({ listAuthors: load }));
vi.mock("@/lib/articles/listCategories", () => ({ listCategories: async () => [] }));
vi.mock("@/lib/settings/ads", () => ({ getAdSettings: vi.fn() }));
vi.mock("@/lib/settings/ads-txt", () => ({ adsTxtMatchesClientId: vi.fn() }));
// The page bodies are not under test here
vi.mock("@/app/admin/orders/OrdersListClient", () => ({ default: () => null }));
vi.mock("@/app/admin/orders/[id]/OrderDetailClient", () => ({ default: () => null }));
vi.mock("@/app/admin/bank-transfers/BankTransfersListClient", () => ({ default: () => null }));
vi.mock("@/app/admin/bank-transfers/[id]/BankTransferDetailClient", () => ({ default: () => null }));
vi.mock("@/app/admin/download-requests/DownloadRequestsClient", () => ({ default: () => null }));
// The users list shows its own message for other errors
vi.mock("@/components/admin/UsersListClient", () => ({
  default: ({ error }: { error?: string }) => (error ? <p role="alert">{error}</p> : null),
}));
vi.mock("@/components/admin/AuthorForm", () => ({ default: () => null }));
vi.mock("@/components/admin/DocumentForm", () => ({ DocumentForm: () => null }));
vi.mock("@/app/admin/documents/DocumentsPageClient", () => ({ default: () => null }));
vi.mock("@/app/admin/authors/AuthorsPageClient", () => ({ default: () => null }));
vi.mock("@/components/admin/reports/reports-export-form", () => ({ default: () => null }));
vi.mock("@/components/admin/settings/SiteSettingsCard", () => ({ SiteSettingsCard: () => null }));
vi.mock("@/components/admin/settings/ContactSettingsCard", () => ({ ContactSettingsCard: () => null }));
vi.mock("@/components/admin/settings/BusinessSettingsCard", () => ({ BusinessSettingsCard: () => null }));
vi.mock("@/components/admin/settings/AnalyticsSettingsCard", () => ({ AnalyticsSettingsCard: () => null }));
vi.mock("@/components/admin/settings/AdsSettingsCard", () => ({ AdsSettingsCard: () => null }));

type Page = (props: object) => Promise<ReactElement>;
const PAGES: [string, () => Promise<{ default: unknown }>][] = [
  ["/admin/orders", () => import("@/app/admin/orders/page")],
  [`/admin/orders/${ID}`, () => import("@/app/admin/orders/[id]/page")],
  ["/admin/bank-transfers", () => import("@/app/admin/bank-transfers/page")],
  [`/admin/bank-transfers/${ID}`, () => import("@/app/admin/bank-transfers/[id]/page")],
  ["/admin/download-requests", () => import("@/app/admin/download-requests/page")],
  ["/admin/documents", () => import("@/app/admin/documents/page")],
  ["/admin/documents/new", () => import("@/app/admin/documents/new/page")],
  [`/admin/documents/${ID}/edit`, () => import("@/app/admin/documents/[id]/edit/page")],
  ["/admin/authors", () => import("@/app/admin/authors/page")],
  ["/admin/authors/new", () => import("@/app/admin/authors/new/page")],
  [`/admin/authors/${ID}/edit`, () => import("@/app/admin/authors/[id]/edit/page")],
  ["/admin/reports", () => import("@/app/admin/reports/page")],
  ["/admin/users", () => import("@/app/admin/users/page")],
  ["/admin/settings", () => import("@/app/admin/settings/page")],
];

async function open(importPage: () => Promise<{ default: unknown }>, code: string) {
  load.mockResolvedValue({ ok: false, code });
  const Page = (await importPage()).default as Page;
  render(await Page({ params: Promise.resolve({ id: ID }), searchParams: Promise.resolve({}) }));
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

  it("offers a retry when the check itself failed", async () => {
    await open(importPage, "unknown");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    if (path === "/admin/users") return; // keeps its own error message
    expect(screen.getByRole("link", { name: "Try again" })).toHaveAttribute("href", path);
  });

  it("still denies a person without the permission", async () => {
    await expect(open(importPage, "not_allowed")).rejects.toThrow(/NOT_FOUND|REDIRECT:\/admin$/);
  });
});
