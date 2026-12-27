// L-022: an Editor can open the panel, so every page an Editor may not use must
// refuse on its own. The real pages, loaders and requireStaff run here.
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { PERMISSION_MAP } from "@/lib/auth/permissions";
import type { UserRole } from "@/types/auth";
import { fakeSession } from "../../helpers/access-token";

type Who = UserRole | "customer" | "signed_out";
let who: Who;
const serviceClient = vi.fn(() => { throw new Error("DATABASE_REACHED"); });

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn(), unstable_cache: (load: unknown) => load, revalidateTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (to: string) => { throw new Error(`REDIRECT:${to}`); },
  usePathname: () => "/admin",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/config", () => ({ publicConfig: {}, serverConfig: {} }));
vi.mock("@/lib/config.upstash", () => ({ upstashConfig: () => null }));
vi.mock("@/lib/ratelimit", () => ({ checkRateLimit: async () => ({ ok: true }) }));
vi.mock("@/lib/audit", () => ({
  writeAuditRow: vi.fn(), writeDenied: vi.fn(), writeSessionStart: vi.fn(), writeSupportRead: vi.fn(),
}));
vi.mock("@/lib/articles/listCategories", () => ({ listCategories: async () => [] }));
vi.mock("@/components/admin/DocumentForm", () => ({ DocumentForm: () => <p>document form</p> }));
vi.mock("@/components/admin/AuthorForm", () => ({ default: () => <p>author form</p> }));
vi.mock("@/lib/supabase/server", () => {
  const user = () =>
    who === "signed_out"
      ? null
      : {
          id: "u1",
          email: "u1@example.test",
          factors: [{ factor_type: "totp", status: "verified" }],
          amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) }],
        };
  const role = () => (who === "customer" || who === "signed_out" ? null : who);
  const row = (data: unknown) => {
    const query = { select: () => query, eq: () => query, single: async () => ({ data, error: null }) };
    return query;
  };
  return {
    createSupabaseServiceRoleClient: () => serviceClient(),
    createSupabaseServerClient: async () => ({
      auth: {
        getUser: async () => ({ data: { user: user() }, error: null }),
        getSession: async () => fakeSession(user()),
        mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal2" } }) },
      },
      from: (table: string) =>
        row(table === "user_roles" ? role() && { role: role() } : { id: "u1", status: "active" }),
      rpc: async (_name: string, { p_action }: { p_action: string }) => ({
        data: PERMISSION_MAP[role() ?? ""]?.includes(p_action) ?? false,
      }),
    }),
  };
});

type Page = (props: object) => Promise<ReactElement>;
async function open(importPage: () => Promise<{ default: unknown }>) {
  const Page = (await importPage()).default as Page;
  render(await Page({ searchParams: Promise.resolve({}) }));
}

beforeEach(() => {
  serviceClient.mockClear();
});

describe.each([
  ["/admin/settings", () => import("@/app/admin/settings/page")],
  ["/admin/users", () => import("@/app/admin/users/page")],
] as const)("%s", (path, importPage) => {
  it.each(["editor", "customer"] as const)("%s gets a clean not-found and no data is read", async (role) => {
    who = role;
    await expect(open(importPage)).rejects.toThrow("NOT_FOUND");
    expect(serviceClient).not.toHaveBeenCalled();
  });

  // The data layer is stubbed: getting as far as it means access was granted.
  it.each(["admin", "super_admin"] as const)("%s is let through to the data", async (role) => {
    who = role;
    await open(importPage).catch((error: Error) => expect(error.message).toBe("DATABASE_REACHED"));
    expect(serviceClient).toHaveBeenCalled();
  });

  it("a signed-out visitor is asked to sign in and no data is read", async () => {
    who = "signed_out";
    await open(importPage);
    expect(screen.getByRole("link", { name: "Go to sign in" })).toHaveAttribute(
      "href",
      `/sign-in?next=${encodeURIComponent(path)}`
    );
    expect(serviceClient).not.toHaveBeenCalled();
  });
});

describe.each([
  ["/admin/documents/new", "document form", () => import("@/app/admin/documents/new/page")],
  ["/admin/authors/new", "author form", () => import("@/app/admin/authors/new/page")],
] as const)("%s", (path, form, importPage) => {
  it.each(["editor", "admin", "super_admin"] as const)("%s gets the form", async (role) => {
    who = role;
    await open(importPage);
    expect(screen.getByText(form)).toBeInTheDocument();
  });

  it("a customer is sent away without the form", async () => {
    who = "customer";
    await expect(open(importPage)).rejects.toThrow(/^REDIRECT:\/admin$/);
  });

  it("a signed-out visitor is asked to sign in", async () => {
    who = "signed_out";
    await open(importPage);
    expect(screen.queryByText(form)).toBeNull();
    expect(screen.getByRole("link", { name: "Go to sign in" })).toHaveAttribute(
      "href",
      `/sign-in?next=${encodeURIComponent(path)}`
    );
  });
});
