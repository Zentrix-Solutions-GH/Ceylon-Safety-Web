import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { checkRateLimit } from "@/lib/ratelimit";
import { getClientIp } from "@/lib/ratelimit/client-ip";
import { getLastFullSignIn, isWithinStaffWindow } from "@/lib/auth/claims";
import { readTokenClaims } from "@/lib/auth/token-claims";
import type { UserRole } from "@/types/auth";

// ── Private response headers (AC6) ───────────────────────────────────────────

const PRIVATE_HEADERS: [string, string][] = [
  ["Cache-Control", "no-store"],
  ["X-Robots-Tag", "noindex, nofollow"],
];

function applyPrivateHeaders(res: NextResponse): NextResponse {
  for (const [key, value] of PRIVATE_HEADERS) {
    res.headers.set(key, value);
  }
  return res;
}

// ── Rate-limit exemptions (AC2) ───────────────────────────────────────────────

const RATE_LIMIT_EXEMPT = new Set([
  "/api/payhere/notify",
  "/api/auth/callback",
]);

function isRateLimitExempt(pathname: string): boolean {
  if (RATE_LIMIT_EXEMPT.has(pathname)) return true;
  if (pathname.startsWith("/api/cron/")) return true;
  return false;
}


// Copy Set-Cookie headers from a NextResponse.next() onto another response, so
// that auth cookies written through the setAll callback (a refreshed session, or
// the clearing done by signOut) reach the browser when we return a different
// NextResponse object.
function forwardCookies(from: NextResponse, to: NextResponse): NextResponse {
  for (const cookie of from.cookies.getAll()) {
    to.cookies.set(cookie.name, cookie.value, cookie);
  }
  return to;
}

// ── Route classification ───────────────────────────────────────────────────────

const GUEST_ONLY_PATHS = new Set([
  "/sign-in",
  "/sign-up",
  "/forgot-password",
  "/verify-email",
]);

const SIGN_IN_AGAIN_PATHS = new Set(["/sign-in", "/forgot-password"]);

// /admin/security and /admin/mfa require staff claim but NOT TOTP (EC4)
const ADMIN_NO_MFA_PATHS = new Set(["/admin/security", "/admin/mfa"]);

function isCustomerPath(pathname: string): boolean {
  if (pathname === "/cart") return true;
  return (
    pathname.startsWith("/checkout/") ||
    pathname === "/checkout" ||
    pathname.startsWith("/purchases/") ||
    pathname === "/purchases" ||
    pathname.startsWith("/profile/") ||
    pathname === "/profile" ||
    pathname.startsWith("/download/") ||
    pathname === "/download"
  );
}

function isAdminPath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

function isSystemPath(pathname: string): boolean {
  return pathname === "/admin/system" || pathname.startsWith("/admin/system/");
}

// Q63 (confirmed 2026-11-03): Editor has full access except User Roles and
// Settings, so it reaches the panel. See EDITOR_PERMISSIONS in
// lib/auth/permissions.ts and migration 20261103000001. Per-screen permission
// checks (requireStaff) still apply.
function hasStaffAccess(role: UserRole | undefined): boolean {
  return role === "super_admin" || role === "admin" || role === "editor";
}

// ── next cookie (AC4) ─────────────────────────────────────────────────────────

const MAX_NEXT_LENGTH = 2048;

// Read back by getSavedPage (lib/auth/cookies.ts) and the authenticator pages.
function setNextCookie(res: NextResponse, req: NextRequest): void {
  const { pathname, search } = req.nextUrl;
  // Browsers drop a cookie over 4 KB; then the page alone is better than nothing.
  const fits = encodeURIComponent(pathname + search).length <= MAX_NEXT_LENGTH;
  const nextUrl = fits ? pathname + search : pathname;
  res.cookies.set("next", nextUrl, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 300, // 5 minutes — short-lived per auth design §4
    path: "/",
  });
}

// ── Middleware ─────────────────────────────────────────────────────────────────

export default async function middleware(req: NextRequest): Promise<NextResponse> {
  const { pathname } = req.nextUrl;

  // ── Step 2: Coarse rate limit for /api/* (AC2, AC7) ──────────────────────────
  if (pathname.startsWith("/api/")) {
    if (!isRateLimitExempt(pathname)) {
      // NextRequest in Next.js 15 does not expose the socket-level remote address.
      // Without it, CF-Connecting-IP cannot be verified against CF ranges.
      // Passing undefined makes getClientIp return undefined, falling back to "unknown".
      // S-002 hosting test will determine the correct header; until then this is best-effort.
      const ip = getClientIp(req.headers, undefined) ?? "unknown";
      const rl = await checkRateLimit({
        limitName: "api_coarse",
        key: ip,
        maxCount: 60,
        windowSeconds: 60,
        mode: "open",
      });
      if (!rl.ok) {
        return new NextResponse(null, {
          status: 429,
          headers: { "Retry-After": "60" },
        });
      }
    }
    // API routes authenticate their own callers (AC7) — pass through without headers
    return NextResponse.next();
  }

  // ── Step 3: Verify/refresh session for page routes only (AC7) ────────────────
  const response = NextResponse.next();

  const supabase = createServerClient(
    process.env["NEXT_PUBLIC_SUPABASE_URL"]!,
    process.env["NEXT_PUBLIC_SUPABASE_ANON_KEY"]!,
    {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (toSet) => {
          toSet.forEach(({ name, value, options }) => {
            req.cookies.set(name, value);
            response.cookies.set(name, value, options);
          });
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const claims = user ? await readTokenClaims(supabase, user.id) : {};
  const { user_role: claimedRole, account_status: claimedStatus } = claims;
  const isSignedIn = !!user;

  // ── Step 4: Route class rules ─────────────────────────────────────────────────

  // Guest-only paths (AC3)
  if (GUEST_ONLY_PATHS.has(pathname)) {
    // Staff outside the full sign-in window (auth design §11) must sign in
    // again, so they may open the form (and its "forgot password" page) while
    // their session still exists.
    const mustSignInAgain =
      SIGN_IN_AGAIN_PATHS.has(pathname) &&
      !!user &&
      hasStaffAccess(claimedRole) &&
      !isWithinStaffWindow(getLastFullSignIn(user, claims));
    if (isSignedIn && !mustSignInAgain) {
      return forwardCookies(response, NextResponse.redirect(new URL("/", req.url)));
    }
    return applyPrivateHeaders(response);
  }

  // /reset-password — not guest-only (AC3)
  if (pathname === "/reset-password") {
    return applyPrivateHeaders(response);
  }

  // Customer paths (AC4)
  if (isCustomerPath(pathname)) {
    if (!isSignedIn) {
      const res = NextResponse.redirect(new URL("/sign-in", req.url));
      setNextCookie(res, req);
      return forwardCookies(response, applyPrivateHeaders(res));
    }
    if (claimedStatus === "suspended") {
      const { error } = await supabase.auth.signOut();
      if (error) console.error("[middleware] signOut failed:", error.message);
      const redirect = applyPrivateHeaders(
        NextResponse.redirect(new URL("/suspended", req.url))
      );
      return forwardCookies(response, redirect);
    }
    return applyPrivateHeaders(response);
  }

  // Admin paths (AC5)
  if (isAdminPath(pathname)) {
    if (!isSignedIn) {
      const res = NextResponse.redirect(new URL("/sign-in", req.url));
      setNextCookie(res, req);
      return forwardCookies(response, applyPrivateHeaders(res));
    }

    // Suspended → sign out unconditionally regardless of role (P1 fix: covers editor)
    if (claimedStatus === "suspended") {
      const { error } = await supabase.auth.signOut();
      if (error) console.error("[middleware] signOut failed:", error.message);
      const redirect = applyPrivateHeaders(
        NextResponse.redirect(new URL("/suspended", req.url))
      );
      return forwardCookies(response, redirect);
    }

    // No staff claim → not found (do not reveal the admin area exists, REQ-150)
    if (!hasStaffAccess(claimedRole)) {
      return forwardCookies(response, new NextResponse(null, { status: 404 }));
    }

    // /admin/system/** — super_admin only (AC5)
    if (isSystemPath(pathname) && claimedRole !== "super_admin") {
      return forwardCookies(response, new NextResponse(null, { status: 404 }));
    }

    // /admin/security and /admin/mfa — staff claim only, no TOTP check (EC4)
    if (ADMIN_NO_MFA_PATHS.has(pathname)) {
      return applyPrivateHeaders(response);
    }

    // All other admin pages — check TOTP enrollment and authenticator assurance level
    // user.factors comes from the JWT and can be up to ~1 hr stale. It is used
    // only as a fast pre-check to route the user to /admin/security. The
    // authoritative real-time guard is getAuthenticatorAssuranceLevel() below.
    const hasTotpEnrolled = user.factors?.some(
      (f) => f.factor_type === "totp" && f.status === "verified"
    ) ?? false;

    if (!hasTotpEnrolled) {
      const res = NextResponse.redirect(new URL("/admin/security", req.url));
      setNextCookie(res, req);
      return forwardCookies(response, applyPrivateHeaders(res));
    }

    // getAuthenticatorAssuranceLevel() is the correct API — user.amr is not
    // present on the object returned by getUser() (it is a JWT-only field).
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    const hasAuthenticatorLevel = aal?.currentLevel === "aal2";

    if (!hasAuthenticatorLevel) {
      const res = NextResponse.redirect(new URL("/admin/mfa", req.url));
      setNextCookie(res, req);
      return forwardCookies(response, applyPrivateHeaders(res));
    }

    return applyPrivateHeaders(response);
  }

  // Any remaining matched path (e.g. /download without a sub-path edge case)
  return applyPrivateHeaders(response);
}
