import type { ActionResult } from "@/types/auth";

type FailureCode = Extract<ActionResult<object>, { ok: false }>["code"];

export type StaffRefusal = "mfa_required" | "reauth_required" | "not_allowed" | "unknown";

/**
 * The code a page loader reports when requireStaff refuses. "Sign in again" and
 * "enter your code" mean "has access, not right now", so the page must be able
 * to tell them from a denial. "unknown" means the check itself failed. Every
 * other refusal is a denial.
 */
export function staffRefusal(code: FailureCode): StaffRefusal {
  return code === "mfa_required" || code === "reauth_required" || code === "unknown" ? code : "not_allowed";
}
