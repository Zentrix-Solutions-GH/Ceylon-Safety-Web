"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { t } from "@/messages/en";
import { formatPrice } from "@/lib/utils/price";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  cancelPendingOrder,
  resolveReview,
  resendOrderEmail,
  adminRegenerateInvoice,
  revokeDownload,
} from "@/lib/admin/actions/orders";
import type { AdminOrderDetail, OrderStatus } from "@/types/order";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Props {
  order: AdminOrderDetail;
  isSuperAdmin: boolean;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const SL_TZ = "Asia/Colombo";

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-LK", {
      timeZone: SL_TZ,
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function statusLabel(status: OrderStatus): string {
  const map: Record<OrderStatus, string> = {
    pending: t("admin.orders.status.pending"),
    pending_verification: t("admin.orders.status.pending_verification"),
    paid: t("admin.orders.status.paid"),
    failed: t("admin.orders.status.failed"),
    cancelled: t("admin.orders.status.cancelled"),
    refunded: t("admin.orders.status.refunded"),
  };
  return map[status] ?? status;
}

function methodLabel(method: string | null): string {
  if (!method) return t("admin.orders.method.unknown");
  if (method === "card") return t("admin.orders.method.card");
  if (method === "bank_transfer") return t("admin.orders.method.bank_transfer");
  return method;
}

function mapErrorCode(code: string, reason?: string): string {
  if (code === "validation_failed" && reason === "already_done") {
    return t("admin.order.detail.err.already_done");
  }
  const map: Record<string, string> = {
    not_allowed: t("admin.order.detail.err.not_allowed"),
    not_found: t("admin.order.detail.err.not_found"),
    email_failed: t("admin.order.detail.err.email_failed"),
    payment_in_progress: t("admin.order.detail.err.payment_in_progress"),
    validation_failed: t("admin.order.detail.err.validation_error"),
    validation_error: t("admin.order.detail.err.validation_error"),
  };
  return map[code] ?? t("admin.order.detail.err.unknown");
}

const CANCELLABLE_STATUSES: OrderStatus[] = ["pending", "pending_verification"];

// ─── Section wrapper ──────────────────────────────────────────────────────────

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6 rounded-md border p-4">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex gap-2 py-1 text-sm">
      <span className="w-40 shrink-0 text-muted-foreground">{label}</span>
      <span>{value}</span>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function OrderDetailClient({ order, isSuperAdmin }: Props) {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);

  // ── Action feedback ──
  const [actionMessage, setActionMessage] = useState<{ text: string; ok: boolean } | null>(null);

  // ── Cancel dialog ──
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");

  // ── Revoke dialog ──
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [revokeEntitlementId, setRevokeEntitlementId] = useState("");
  const [revokeReason, setRevokeReason] = useState("");

  function clearMessage() {
    setActionMessage(null);
  }

  async function handleResendEmail() {
    clearMessage();
    setIsPending(true);
    try {
      const result = await resendOrderEmail(order.orderId);
      router.refresh();
      if (result.ok) {
        setActionMessage({ text: t("admin.order.detail.success.resend_email"), ok: true });
      } else {
        setActionMessage({ text: mapErrorCode(result.code, result.reason), ok: false });
      }
    } finally {
      setIsPending(false);
    }
  }

  async function handleResolveReview() {
    clearMessage();
    setIsPending(true);
    try {
      // NOTE_SCHEMA = z.string().min(0).max(500): empty note is valid for resolve-review (flag-clear only)
      const result = await resolveReview(order.orderId, "");
      router.refresh();
      if (result.ok) {
        setActionMessage({ text: t("admin.order.detail.success.resolve_review"), ok: true });
      } else {
        setActionMessage({ text: mapErrorCode(result.code, result.reason), ok: false });
      }
    } finally {
      setIsPending(false);
    }
  }

  async function handleRegenerateInvoice() {
    clearMessage();
    setIsPending(true);
    try {
      const result = await adminRegenerateInvoice(order.orderId);
      router.refresh();
      if (result.ok) {
        setActionMessage({ text: t("admin.order.detail.success.regenerate_invoice"), ok: true });
      } else {
        setActionMessage({ text: mapErrorCode(result.code, result.reason), ok: false });
      }
    } finally {
      setIsPending(false);
    }
  }

  function openCancelDialog() {
    clearMessage();
    setCancelReason("");
    setCancelOpen(true);
  }

  async function handleCancelSubmit() {
    setIsPending(true);
    try {
      const result = await cancelPendingOrder(order.orderId, cancelReason);
      router.refresh();
      setCancelOpen(false);
      if (result.ok) {
        setActionMessage({ text: t("admin.order.detail.success.cancel_order"), ok: true });
      } else {
        setActionMessage({ text: mapErrorCode(result.code, result.reason), ok: false });
      }
    } finally {
      setIsPending(false);
    }
  }

  function openRevokeDialog(entitlementId: string) {
    clearMessage();
    setRevokeEntitlementId(entitlementId);
    setRevokeReason("");
    setRevokeOpen(true);
  }

  async function handleRevokeSubmit() {
    setIsPending(true);
    try {
      const result = await revokeDownload(order.orderId, revokeEntitlementId, revokeReason);
      router.refresh();
      setRevokeOpen(false);
      if (result.ok) {
        setActionMessage({ text: t("admin.order.detail.success.revoke_download"), ok: true });
      } else {
        setActionMessage({ text: mapErrorCode(result.code, result.reason), ok: false });
      }
    } finally {
      setIsPending(false);
    }
  }

  const canCancel = CANCELLABLE_STATUSES.includes(order.status);

  return (
    <div>
      {/* Header */}
      <div className="mb-6 flex items-center gap-4">
        <Link
          href="/admin/orders"
          className="text-sm text-muted-foreground hover:underline"
        >
          {t("admin.order.detail.back")}
        </Link>
        <h1 className="text-2xl font-semibold">
          {t("admin.order.detail.heading_prefix")} #{order.orderNumber}
        </h1>
      </div>

      {/* Feedback message */}
      {actionMessage && (
        <div
          className={`mb-4 rounded-md px-4 py-2 text-sm ${
            actionMessage.ok
              ? "bg-green-50 text-green-800"
              : "bg-red-50 text-red-800"
          }`}
          role="status"
        >
          {actionMessage.text}
        </div>
      )}

      {/* Review section — EC2 */}
      {order.needsReview && (
        <Section title={t("admin.order.detail.section.review")}>
          <Row
            label={t("admin.order.detail.label.review_reason")}
            value={order.reviewReason ?? "—"}
          />
          {/* AC2/M16: resolve review is a mutating action — Super Admin only in Release 1 */}
          {isSuperAdmin && (
            <div className="mt-3">
              <Button
                size="sm"
                variant="outline"
                disabled={isPending}
                onClick={handleResolveReview}
              >
                {t("admin.order.detail.btn.resolve_review")}
              </Button>
            </div>
          )}
        </Section>
      )}

      {/* Order information */}
      <Section title={t("admin.order.detail.section.order_info")}>
        <Row label={t("admin.order.detail.label.order_number")} value={order.orderNumber} />
        <Row label={t("admin.order.detail.label.date")} value={formatDate(order.createdAt)} />
        <Row label={t("admin.order.detail.label.status")} value={statusLabel(order.status)} />
        <Row label={t("admin.order.detail.label.method")} value={methodLabel(order.paymentMethod)} />
        <Row
          label={t("admin.order.detail.label.total")}
          value={formatPrice(order.totalCents)}
        />
        {order.invoiceUrl && (
          <Row
            label={t("admin.order.detail.label.invoice")}
            value={
              <a
                href={order.invoiceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-primary"
              >
                {t("admin.order.detail.label.invoice_link")}
              </a>
            }
          />
        )}
      </Section>

      {/* Buyer */}
      <Section title={t("admin.order.detail.section.buyer")}>
        <Row label={t("admin.order.detail.label.buyer_name")} value={order.buyerName} />
        <Row label={t("admin.order.detail.label.buyer_email")} value={order.buyerEmail} />
        {order.billingSnapshot.phone && (
          <Row label={t("admin.order.detail.label.phone")} value={order.billingSnapshot.phone} />
        )}
        {order.billingSnapshot.company && (
          <Row label={t("admin.order.detail.label.company")} value={order.billingSnapshot.company} />
        )}
        {order.couponSnapshot && (
          <Row
            label={t("admin.order.detail.label.coupon")}
            value={`${order.couponSnapshot.code} (${order.couponSnapshot.type} ${order.couponSnapshot.value})`}
          />
        )}
      </Section>

      {/* Items */}
      <Section title={t("admin.order.detail.section.items")}>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className="pb-2 font-medium">{t("admin.order.detail.label.item_title")}</th>
              <th className="pb-2 font-medium">{t("admin.order.detail.label.language")}</th>
              <th className="pb-2 text-right font-medium">{t("admin.order.detail.label.total")}</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.orderItemId} className="border-b last:border-0">
                <td className="py-2">{item.titleSnapshot}</td>
                <td className="py-2">{item.language}</td>
                <td className="py-2 text-right">{formatPrice(item.lineTotalCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      {/* Payment events */}
      <Section title={t("admin.order.detail.section.payment_events")}>
        {order.paymentEvents.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("admin.order.detail.label.no_payment_events")}</p>
        ) : (
          <ul className="space-y-2">
            {order.paymentEvents.map((ev) => (
              <li key={ev.id} className="text-sm">
                <span className="text-muted-foreground">{formatDate(ev.receivedAt)}</span>
                {" · "}
                <span>Code {ev.statusCode}</span>
                {ev.outcome && <span> · {ev.outcome}</span>}
                {/* AC1: payload masked — only shown for super_admin when backend sends it */}
                {isSuperAdmin && ev.payload && (
                  <details className="mt-1">
                    <summary className="cursor-pointer text-xs text-muted-foreground">
                      {t("admin.order.detail.label.gateway_payload")}
                    </summary>
                    <pre className="mt-1 overflow-auto rounded bg-muted p-2 text-xs">
                      {JSON.stringify(ev.payload, null, 2)}
                    </pre>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {/* Downloads */}
      {order.downloads.length > 0 && (
        <Section title={t("admin.order.detail.section.downloads")}>
          <ul className="space-y-2">
            {order.downloads.map((dl) => (
              <li key={dl.entitlementId} className="flex items-center gap-4 text-sm">
                <span>{dl.language}</span>
                <span className="text-muted-foreground">
                  {dl.downloadsUsed}/{dl.downloadLimit} {t("admin.order.detail.label.downloads_used")}
                </span>
                {dl.revokedAt ? (
                  <span className="text-destructive text-xs">
                    {t("admin.order.detail.label.revoked")}
                  </span>
                ) : (
                  /* AC2: revoke only for super_admin, only when 0 downloads used */
                  isSuperAdmin && dl.downloadsUsed === 0 && (
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={isPending}
                      onClick={() => openRevokeDialog(dl.entitlementId)}
                    >
                      {t("admin.order.detail.btn.revoke")}
                    </Button>
                  )
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {/* Bank slips — read-only here; approve/reject in S-097 */}
      {order.bankSlips.length > 0 && (
        <Section title={t("admin.order.detail.section.bank_slips")}>
          <ul className="space-y-2">
            {order.bankSlips.map((slip) => (
              <li key={slip.id} className="text-sm">
                <span className="text-muted-foreground">{formatDate(slip.uploadedAt)}</span>
                {" · "}
                <span>{slip.status}</span>
                {slip.reviewer && <span> · {slip.reviewer}</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {/* Action buttons */}
      <div className="flex flex-wrap gap-3">
        {/* AC2/M16: resend email is a mutating action — Super Admin only in Release 1 */}
        {isSuperAdmin && (
          <Button size="sm" variant="outline" disabled={isPending} onClick={handleResendEmail}>
            {t("admin.order.detail.btn.resend_email")}
          </Button>
        )}

        {/* AC2/M16: cancel is Super Admin only in Release 1 */}
        {isSuperAdmin && canCancel && (
          <Button size="sm" variant="outline" disabled={isPending} onClick={openCancelDialog}>
            {t("admin.order.detail.btn.cancel_order")}
          </Button>
        )}

        {/* AC2: Super Admin only — regenerate invoice (paid orders) */}
        {isSuperAdmin && order.status === "paid" && (
          <Button
            size="sm"
            variant="outline"
            disabled={isPending}
            onClick={handleRegenerateInvoice}
          >
            {t("admin.order.detail.btn.regenerate_invoice")}
          </Button>
        )}

        {/* checkPaymentStatus: hidden in Release 1 — backend stub returns not_implemented */}
      </div>

      {/* Cancel dialog — AC3 */}
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("admin.order.detail.btn.cancel_order")}</DialogTitle>
          </DialogHeader>
          <p className="text-sm">
            {t("admin.order.detail.confirm.cancel_order")}{" "}
            <strong>{order.orderNumber}</strong>
          </p>
          <div className="mt-2 space-y-1">
            <Label htmlFor="cancel-reason">{t("admin.order.detail.label.reason")}</Label>
            <Input
              id="cancel-reason"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder={t("admin.order.detail.label.reason_placeholder")}
            />
          </div>
          <DialogFooter className="mt-4">
            <Button
              variant="outline"
              onClick={() => setCancelOpen(false)}
              disabled={isPending}
            >
              {t("admin.order.detail.btn.close")}
            </Button>
            <Button
              variant="destructive"
              disabled={isPending || cancelReason.trim().length === 0}
              onClick={handleCancelSubmit}
            >
              {t("admin.order.detail.btn.cancel_order")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Revoke dialog — AC3 */}
      <Dialog open={revokeOpen} onOpenChange={setRevokeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("admin.order.detail.btn.revoke_download")}</DialogTitle>
          </DialogHeader>
          <p className="text-sm">{t("admin.order.detail.confirm.revoke")}</p>
          <div className="mt-2 space-y-1">
            <Label htmlFor="revoke-reason">{t("admin.order.detail.label.reason")}</Label>
            <Input
              id="revoke-reason"
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder={t("admin.order.detail.label.reason_placeholder")}
            />
          </div>
          <DialogFooter className="mt-4">
            <Button
              variant="outline"
              onClick={() => setRevokeOpen(false)}
              disabled={isPending}
            >
              {t("admin.order.detail.btn.close")}
            </Button>
            <Button
              variant="destructive"
              disabled={isPending || revokeReason.trim().length === 0}
              onClick={handleRevokeSubmit}
            >
              {t("admin.order.detail.btn.revoke_download")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
