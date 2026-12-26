import { describe, it, expect } from "vitest";
import { buildSessionUser, isWithinStaffWindow, STAFF_WINDOW_HOURS } from "@/lib/auth/claims";

const NOW_ISO = new Date().toISOString();

function baseUser(overrides: object = {}) {
  return {
    id: "u1",
    email: "u@example.com",
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: NOW_ISO,
    ...overrides,
  };
}

describe("buildSessionUser — EC4: AMR fallback to last_sign_in_at", () => {
  it("uses last_sign_in_at when amr is absent", () => {
    const signInTime = new Date(Date.now() - 3600 * 1000).toISOString();
    const user = buildSessionUser(
      baseUser({ last_sign_in_at: signInTime }) as never,
      {}
    );

    expect(user.lastFullSignIn).toBe(signInTime);
    expect(user.hasAuthenticatorLevel).toBe(false);
  });

  // Empty means unreadable or malformed, so the sign-in time is not known.
  it("does not use last_sign_in_at when amr is empty", () => {
    const user = buildSessionUser(baseUser({ last_sign_in_at: NOW_ISO }) as never, { amr: [] });

    expect(user.lastFullSignIn).toBeUndefined();
    expect(user.hasAuthenticatorLevel).toBe(false);
  });

  // last_sign_in_at belongs to the user: signing in on a phone updates it for an
  // old laptop session too. The session's own token must decide.
  it("uses this session's sign-in time, not a later sign-in on another device", () => {
    const threeDaysAgo = Math.floor(Date.now() / 1000) - 3 * 86400;
    const user = buildSessionUser(
      baseUser({ last_sign_in_at: NOW_ISO }) as never,
      { amr: [{ method: "totp", timestamp: threeDaysAgo }, { method: "password", timestamp: threeDaysAgo }] }
    );

    expect(user.lastFullSignIn).toBe(new Date(threeDaysAgo * 1000).toISOString());
    expect(isWithinStaffWindow(user.lastFullSignIn)).toBe(false);
  });

  it.each(["password", "oauth", "otp", "magiclink"])(
    "counts %s as a full sign-in",
    (method) => {
      const ts = Math.floor(Date.now() / 1000) - 600;
      const user = buildSessionUser(baseUser() as never, { amr: [{ method, timestamp: ts }] });
      expect(user.lastFullSignIn).toBe(new Date(ts * 1000).toISOString());
    }
  );

  it("does not fall back to last_sign_in_at when the session has no full sign-in", () => {
    const user = buildSessionUser(
      baseUser({ last_sign_in_at: NOW_ISO }) as never,
      { amr: [{ method: "totp", timestamp: Math.floor(Date.now() / 1000) }] }
    );
    expect(user.lastFullSignIn).toBeUndefined();
  });

  it("sets hasAuthenticatorLevel true only when totp appears in amr", () => {
    const ts = Math.floor(Date.now() / 1000) - 600;
    const password = { method: "password", timestamp: ts };
    const withTotp = buildSessionUser(baseUser() as never, { amr: [password, { method: "totp", timestamp: ts }] });
    const withoutTotp = buildSessionUser(baseUser() as never, { amr: [password] });

    expect(withTotp.hasAuthenticatorLevel).toBe(true);
    expect(withoutTotp.hasAuthenticatorLevel).toBe(false);
  });
});

describe("isWithinStaffWindow", () => {
  it(`returns true for a sign-in less than ${STAFF_WINDOW_HOURS}h ago`, () => {
    const recent = new Date(Date.now() - (STAFF_WINDOW_HOURS - 1) * 3600 * 1000).toISOString();
    expect(isWithinStaffWindow(recent)).toBe(true);
  });

  it(`returns false for a sign-in more than ${STAFF_WINDOW_HOURS}h ago`, () => {
    const stale = new Date(Date.now() - (STAFF_WINDOW_HOURS + 1) * 3600 * 1000).toISOString();
    expect(isWithinStaffWindow(stale)).toBe(false);
  });

  it("returns false when lastFullSignIn is undefined (EC4 — no AMR, no last_sign_in_at)", () => {
    expect(isWithinStaffWindow(undefined)).toBe(false);
  });
});
