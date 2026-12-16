"use server";

import { z } from "zod";
import { requireActiveAccount } from "@/lib/auth/server";
import { requestDownload } from "@/lib/downloads/requests";
import { resendMyReceiptLib } from "@/lib/orders/resend-receipt";
import { cancelPendingOrder } from "@/lib/orders/create";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/types/api";

/**
 * Server action: submit a download request for the given entitlement.
 * Security: session checked via requireActiveAccount before delegating to lib.
 */
export async function requestDownloadAction(
  entitlementId: string,
): Promise<ActionResult<{ requestId: string }>> {
  if (!z.string().uuid().safeParse(entitlementId).success) {
    return { ok: false, code: "validation_failed" };
  }

  const auth = await requireActiveAccount();
  if (!auth.ok) return { ok: false, code: "not_allowed" };

  return requestDownload({ entitlementId, userId: auth.user.id });
}

/**
 * Server action: resend receipt email for the given order.
 * Security: ownership + active-account check inside resendMyReceiptLib.
 * Rate limit: 3 per order per day (enforced in lib).
 */
export async function resendReceiptAction(
  orderId: string,
): Promise<{ ok: boolean; code?: "rate_limited" | "error" }> {
  const auth = await requireActiveAccount();
  if (!auth.ok) return { ok: false, code: "error" };

  const supabase = await createSupabaseServerClient();
  const result = await resendMyReceiptLib(orderId, auth.user.id, supabase);
  if (result.ok) return { ok: true };
  if (result.error === "Rate limit: too many resend requests today") {
    return { ok: false, code: "rate_limited" };
  }
  return { ok: false, code: "error" };
}

/**
 * Server action: cancel a pending card order.
 * Security: ownership enforced inside cancelPendingOrder via RPC advisory lock + user_id check.
 */
export async function cancelOrderAction(
  orderId: string,
): Promise<ActionResult> {
  if (!z.string().uuid().safeParse(orderId).success) {
    return { ok: false, code: "validation_failed" };
  }
  return cancelPendingOrder(orderId);
}
