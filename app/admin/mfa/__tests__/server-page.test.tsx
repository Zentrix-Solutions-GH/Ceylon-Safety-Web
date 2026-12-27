// L-022: /admin/mfa server page — redirect when already at authenticator level

import { describe, it, expect, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: (url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth/server", () => ({
  requireStaffNoMfa: vi.fn(async () => ({
    ok: true,
    user: { hasTotpEnrolled: true, hasAuthenticatorLevel: true },
  })),
}));
vi.mock("../MfaPageClient", () => ({ default: () => null }));

import MfaPage from "../page";

describe("MfaPage — already at authenticator level", () => {
  // /admin opens for every staff role; /admin/dashboard does not (Editor).
  it("redirects to /admin", async () => {
    await expect(MfaPage()).rejects.toThrow(/^NEXT_REDIRECT:\/admin$/);
  });
});
