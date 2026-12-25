// L-022: these pages must not lose the page saved by middleware when the person
// has to sign in again.
import { beforeEach, describe, expect, it, vi } from "vitest";

let savedPage: string | undefined;

vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw new Error(`REDIRECT:${to}`); },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (savedPage ? { value: savedPage } : undefined) }),
}));
vi.mock("@/lib/auth/server", () => ({
  requireStaffNoMfa: async () => ({ ok: false, code: "reauth_required" }),
}));
vi.mock("@/lib/admin/actions/mfa-enrolment", () => ({ startMFAEnrolment: vi.fn() }));
vi.mock("@/app/admin/mfa/MfaPageClient", () => ({ default: () => null }));
vi.mock("@/app/admin/security/SecurityPageClient", () => ({ default: () => null }));

describe.each([
  ["/admin/mfa", () => import("@/app/admin/mfa/page")],
  ["/admin/security", () => import("@/app/admin/security/page")],
])("%s when the person must sign in again", (_path, importPage) => {
  beforeEach(() => {
    savedPage = undefined;
  });

  it.each([
    ["the saved page", "/admin/articles", "%2Fadmin%2Farticles"],
    ["the admin home without one", undefined, "%2Fadmin"],
    ["the admin home for a hostile value", "//evil.com", "%2Fadmin"],
  ])("returns to %s", async (_what, saved, next) => {
    savedPage = saved;
    const { default: Page } = await importPage();
    await expect(Page()).rejects.toThrow(new Error(`REDIRECT:/sign-in?next=${next}`));
  });
});
