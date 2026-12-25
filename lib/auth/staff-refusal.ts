import type { ActionResult } from "@/types/auth";

type FailureCode = Extract<ActionResult<object>, { ok: false }>["code"];

/**
 * The code a page loader reports when requireStaff refuses. "Sign in again" and
 * "enter your code" mean "has access, not right now", so the page must be able
 * to tell them from a denial. Every other refusal is a denial.
 */
export function staffRefusal(code: FailureCode): "mfa_required" | "reauth_required" | "not_allowed" {
  return code === "mfa_required" || code === "reauth_required" ? code : "not_allowed";
}
