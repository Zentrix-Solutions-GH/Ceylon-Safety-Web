import type { User } from "@supabase/supabase-js";
import type { SessionUser } from "@/types/auth";
import type { TokenClaims } from "@/lib/auth/token-claims";

const STAFF_WINDOW_HOURS = 12;

// A "full sign-in" is one of these. TOTP alone is not: it is the authenticator step.
const FULL_AUTH_METHODS = new Set(["password", "magiclink", "otp", "oauth"]);

/**
 * When this session last had a full sign-in (auth design §11). Read from the
 * session's own token: last_sign_in_at belongs to the user, so a sign-in on
 * another device would renew an old session. It is used only when the token
 * has no record of its methods (EC4). An empty record means the token could not
 * be read, so the time is unknown and staff must sign in again.
 */
export function getLastFullSignIn(user: User, claims: TokenClaims): string | undefined {
  if (!claims.amr) return user.last_sign_in_at ?? undefined;

  const times = claims.amr.filter((a) => FULL_AUTH_METHODS.has(a.method)).map((a) => a.timestamp);
  return times.length > 0 ? new Date(Math.max(...times) * 1000).toISOString() : undefined;
}

/**
 * Build a SessionUser from the Supabase-verified user object and the claims of
 * its access token (readTokenClaims).
 */
export function buildSessionUser(user: User, claims: TokenClaims): SessionUser {
  const factors = (user as { factors?: { factor_type: string; status: string }[] }).factors ?? [];
  const hasTotpEnrolled = factors.some(
    (f) => f.factor_type === "totp" && f.status === "verified"
  );

  return {
    id: user.id,
    email: user.email ?? "",
    claimedRole: claims.user_role,
    claimedStatus: claims.account_status,
    lastFullSignIn: getLastFullSignIn(user, claims),
    hasAuthenticatorLevel: claims.amr?.some((a) => a.method === "totp") ?? false,
    hasTotpEnrolled,
  };
}

export function isWithinStaffWindow(lastFullSignIn: string | undefined): boolean {
  if (!lastFullSignIn) return false;
  const elapsed = Date.now() - new Date(lastFullSignIn).getTime();
  return elapsed < STAFF_WINDOW_HOURS * 60 * 60 * 1000;
}

export { STAFF_WINDOW_HOURS };
