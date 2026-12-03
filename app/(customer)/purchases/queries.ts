import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { BankSlipStatus } from "@/types/bank-slip";
import type { MyOrder } from "@/types/order";

export interface PurchaseListItem extends MyOrder {
  paymentMethod: string | null;
  /** Latest bank slip status, or null if not a bank-transfer order. */
  bankSlipStatus: BankSlipStatus | null;
  bankSlipRejectionReason: string | null;
  invoiceUrl: string | null;
}

/**
 * Returns the authenticated user's orders newest-first.
 * RLS: user_id = auth.uid() — no extra filter needed; the Supabase client carries the session.
 * Caller must already have verified the session before calling this.
 */
export async function getMyOrders(userId: string): Promise<PurchaseListItem[]> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from("orders")
    .select(`
      id,
      order_number,
      status,
      total_cents,
      created_at,
      payment_method,
      invoices ( pdf_key ),
      order_items (
        id,
        document_id,
        title_snapshot,
        language,
        line_total_cents,
        entitlements ( id )
      ),
      bank_transfer_slips (
        status,
        rejection_reason
      )
    `)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .order("created_at", { ascending: false, foreignTable: "bank_transfer_slips" });

  if (error || !data) return [];

  return data.map((row) => {
    const slips = Array.isArray(row.bank_transfer_slips) ? row.bank_transfer_slips : [];
    const latestSlip = slips[0] as { status: BankSlipStatus; rejection_reason: string | null } | undefined;
    const invoiceRow = Array.isArray(row.invoices) ? row.invoices[0] : (row.invoices as { pdf_key: string | null } | null);

    return {
      orderId: row.id,
      orderNumber: row.order_number,
      status: row.status as PurchaseListItem["status"],
      totalCents: row.total_cents,
      createdAt: row.created_at,
      paymentMethod: row.payment_method ?? null,
      bankSlipStatus: latestSlip?.status ?? null,
      bankSlipRejectionReason: latestSlip?.rejection_reason ?? null,
      invoiceUrl: invoiceRow?.pdf_key ? `/api/invoice/${row.id}` : null,
      items: (row.order_items ?? []).map((item: {
        id: string;
        document_id: string | null;
        title_snapshot: string;
        language: string | null;
        line_total_cents: number;
        entitlements: Array<{ id: string }> | null;
      }) => ({
        orderItemId: item.id,
        documentId: item.document_id ?? "",
        titleSnapshot: item.title_snapshot,
        language: (item.language ?? "en") as PurchaseListItem["items"][number]["language"],
        lineTotalCents: item.line_total_cents,
        entitlementId: item.entitlements?.[0]?.id ?? null,
      })),
    };
  });
}

/**
 * Returns open download_request ids keyed by entitlement_id for the given user.
 * Used to determine whether RequestDownloadButton should show "Request sent".
 */
export async function getOpenDownloadRequestsByEntitlement(
  userId: string,
  entitlementIds: string[],
): Promise<Set<string>> {
  if (entitlementIds.length === 0) return new Set();

  const supabase = await createSupabaseServerClient();

  const { data } = await supabase
    .from("download_requests")
    .select("entitlement_id")
    .eq("user_id", userId)
    .eq("status", "open")
    .in("entitlement_id", entitlementIds);

  return new Set((data ?? []).map((r: { entitlement_id: string }) => r.entitlement_id));
}


export interface PurchaseDetail {
  orderId: string;
  orderNumber: string;
  status: PurchaseListItem["status"];
  totalCents: number;
  createdAt: string;
  paymentMethod: string | null;
  billingName: string | null;
  billingEmail: string | null;
  billingPhone: string | null;
  billingAddress: string | null;
  invoiceUrl: string | null;
  items: PurchaseListItem["items"];
  bankSlipStatus: BankSlipStatus | null;
  bankSlipRejectionReason: string | null;
}

/**
 * Fetches a single order for the authenticated user, including billing snapshot.
 * Returns null if the order doesn't exist or belongs to another user.
 * RLS: user_id = auth.uid() enforced by Supabase row-level policy.
 */
export async function getMyOrderDetail(
  orderId: string,
  userId: string,
): Promise<PurchaseDetail | null> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from("orders")
    .select(`
      id,
      order_number,
      status,
      total_cents,
      created_at,
      payment_method,
      billing_name,
      billing_email,
      billing_phone,
      billing_address,
      invoices ( pdf_key ),
      order_items (
        id,
        document_id,
        title_snapshot,
        language,
        line_total_cents,
        entitlements ( id )
      ),
      bank_transfer_slips (
        status,
        rejection_reason
      )
    `)
    .eq("id", orderId)
    .eq("user_id", userId)
    .order("created_at", { ascending: false, foreignTable: "bank_transfer_slips" })
    .single();

  if (error || !data) return null;

  const slips = Array.isArray(data.bank_transfer_slips) ? data.bank_transfer_slips : [];
  const latestSlip = slips[slips.length - 1] as { status: BankSlipStatus; rejection_reason: string | null } | undefined;
  const invoiceRow = Array.isArray(data.invoices) ? data.invoices[0] : (data.invoices as { pdf_key: string | null } | null);

  return {
    orderId: data.id,
    orderNumber: data.order_number,
    status: data.status as PurchaseDetail["status"],
    totalCents: data.total_cents,
    createdAt: data.created_at,
    paymentMethod: data.payment_method ?? null,
    billingName: data.billing_name ?? null,
    billingEmail: data.billing_email ?? null,
    billingPhone: data.billing_phone ?? null,
    billingAddress: data.billing_address ? JSON.stringify(data.billing_address) : null,
    invoiceUrl: invoiceRow?.pdf_key ? `/api/invoice/${orderId}` : null,
    bankSlipStatus: latestSlip?.status ?? null,
    bankSlipRejectionReason: latestSlip?.rejection_reason ?? null,
    items: (data.order_items ?? []).map((item: {
      id: string;
      document_id: string | null;
      title_snapshot: string;
      language: string | null;
      line_total_cents: number;
      entitlements: Array<{ id: string }> | null;
    }) => ({
      orderItemId: item.id,
      documentId: item.document_id ?? "",
      titleSnapshot: item.title_snapshot,
      language: (item.language ?? "en") as PurchaseListItem["items"][number]["language"],
      lineTotalCents: item.line_total_cents,
      entitlementId: item.entitlements?.[0]?.id ?? null,
    })),
  };
}
