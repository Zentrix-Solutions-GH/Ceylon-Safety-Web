import { t } from "@/messages/en";

/** Badge variant for an order status, shared between the list and detail pages. */
export function statusBadgeVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  if (status === "paid") return "default";
  if (status === "pending" || status === "pending_verification") return "secondary";
  if (status === "expired" || status === "failed" || status === "cancelled") return "destructive";
  return "outline";
}

/** Human-readable label for an order status, shared between the list and detail pages. */
export function statusLabel(status: string): string {
  const key = `purchases.status.${status}` as Parameters<typeof t>[0];
  try {
    return t(key);
  } catch {
    return status;
  }
}
