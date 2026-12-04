"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { t, errorMessage } from "@/messages/en";
import { approveBankOrder, rejectBankOrder } from "@/lib/admin/actions/bank-transfers";
import type { BankTransferDetail } from "@/types/bank-slip";

// ─── SlipViewer ───────────────────────────────────────────────────────────────
function SlipViewer({ slipId }: { slipId: string }) {
  const [url, setUrl] = React.useState<string | null>(null);
  const [error, setError] = React.useState(false);
  const [loading, setLoading] = React.useState(true);

  const load = React.useCallback(async () => {
    setError(false);
    setLoading(true);
    try {
      const res = await fetch(`/api/bank-slip/${slipId}`, { cache: "no-store" });
      if (!res.ok) throw new Error("failed");
      const { url: signedUrl } = await res.json() as { url: string };
      setUrl(signedUrl);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [slipId]);

  React.useEffect(() => { void load(); }, [load]);

  if (loading) return <p className="text-muted-foreground text-sm">{t("admin.bank_transfers.detail.slip_loading")}</p>;
  if (error || !url) return (
    <div className="border rounded p-4">
      <button onClick={() => void load()} className="text-sm underline text-primary">{t("admin.bank_transfers.detail.slip_error")}</button>
    </div>
  );
  return (
    <div className="border rounded overflow-hidden max-w-lg">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={t("admin.bank_transfers.detail.slip_alt")} className="w-full object-contain max-h-[500px]" />
    </div>
  );
}

// ─── ApprovalActions ──────────────────────────────────────────────────────────
function ApprovalActions({ detail, onSuccess }: { detail: BankTransferDetail; onSuccess: (msg: string) => void }) {
  const [mode, setMode] = React.useState<"idle" | "reject">("idle");
  const [reason, setReason] = React.useState("");
  const [mfaCode, setMfaCode] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const isSelf = detail.orderUserId === detail.currentUserId;

  async function handleApprove() {
    setError(null);
    setPending(true);
    const result = await approveBankOrder(detail.orderId, detail.latestSlipId, mfaCode || undefined);
    setPending(false);
    if (!result.ok) {
      if (result.code === "not_allowed") {
        setError(errorMessage(result.code));
        return;
      }
      if (result.code === "validation_failed") {
        const r = (result as { reason?: string }).reason;
        if (r === "already_done") { setError(t("admin.bank_transfers.detail.already_paid")); return; }
        setError(errorMessage(result.code));
        return;
      }
      setError(errorMessage(result.code));
      return;
    }
    onSuccess(t("admin.bank_transfers.detail.success_approve"));
  }

  async function handleReject(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) return;
    setError(null);
    setPending(true);
    const result = await rejectBankOrder(detail.orderId, detail.latestSlipId, reason.trim(), mfaCode || undefined);
    setPending(false);
    if (!result.ok) {
      if ((result as { reason?: string }).reason === "already_done") {
        setError(t("admin.bank_transfers.detail.already_paid"));
        return;
      }
      setError(errorMessage(result.code));
      return;
    }
    onSuccess(t("admin.bank_transfers.detail.success_reject"));
  }

  return (
    <div className="space-y-4">
      {/* MFA code field — always shown */}
      <div>
        <label htmlFor="mfa-code" className="text-sm font-medium">{t("admin.bank_transfers.detail.mfa_label")}</label>
        <input
          id="mfa-code"
          type="text"
          inputMode="numeric"
          maxLength={6}
          value={mfaCode}
          onChange={(e) => setMfaCode(e.target.value)}
          placeholder={t("admin.bank_transfers.detail.mfa_placeholder")}
          className="mt-1 w-full border rounded px-3 py-2 text-sm"
        />
      </div>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      {mode === "idle" && (
        <div className="flex gap-3">
          <div className="relative group">
            <button
              onClick={() => void handleApprove()}
              disabled={pending || isSelf}
              aria-disabled={isSelf}
              className="rounded px-4 py-2 text-sm font-medium bg-primary text-primary-foreground disabled:opacity-50"
            >
              {pending ? t("admin.bank_transfers.detail.submitting") : t("admin.bank_transfers.detail.approve")}
            </button>
            {isSelf && (
              <span role="tooltip" className="absolute left-0 top-full mt-1 z-10 whitespace-nowrap rounded bg-popover px-2 py-1 text-xs shadow hidden group-hover:block">
                {t("admin.bank_transfers.detail.self_approval")}
              </span>
            )}
          </div>
          <button
            onClick={() => setMode("reject")}
            disabled={pending}
            className="rounded px-4 py-2 text-sm font-medium border disabled:opacity-50"
          >
            {t("admin.bank_transfers.detail.reject")}
          </button>
        </div>
      )}

      {mode === "reject" && (
        <form onSubmit={(e) => void handleReject(e)} className="space-y-3">
          <div>
            <label htmlFor="reason" className="text-sm font-medium">{t("admin.bank_transfers.detail.reason_label")}</label>
            <textarea
              id="reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("admin.bank_transfers.detail.reason_placeholder")}
              required
              rows={3}
              className="mt-1 w-full border rounded px-3 py-2 text-sm"
            />
          </div>
          <div className="flex gap-3">
            <button type="submit" disabled={pending || !reason.trim()} className="rounded px-4 py-2 text-sm font-medium bg-destructive text-destructive-foreground disabled:opacity-50">
              {pending ? t("admin.bank_transfers.detail.submitting") : t("admin.bank_transfers.detail.reject")}
            </button>
            <button type="button" onClick={() => setMode("idle")} className="rounded px-4 py-2 text-sm border">
              {t("admin.bank_transfers.detail.cancel")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

// ─── BankTransferDetailClient ─────────────────────────────────────────────────
export default function BankTransferDetailClient({ detail }: { detail: BankTransferDetail }) {
  const router = useRouter();
  const [toast, setToast] = React.useState<string | null>(null);

  function handleSuccess(msg: string) {
    setToast(msg);
    setTimeout(() => { router.push("/admin/bank-transfers"); }, 1500);
  }

  return (
    <div className="max-w-2xl space-y-6">
      <Link href="/admin/bank-transfers" className="text-sm underline text-primary">{t("admin.bank_transfers.detail.back")}</Link>

      {/* Order info */}
      <div className="grid grid-cols-2 gap-4 rounded border p-4 text-sm">
        <div><span className="font-medium">{t("admin.bank_transfers.detail.order_number")}:</span> {detail.orderNumber}</div>
        <div><span className="font-medium">{t("admin.bank_transfers.detail.amount")}:</span> {t("admin.bank_transfers.amount_lkr").replace("{amount}", (detail.amountCents / 100).toLocaleString("en-LK"))}</div>
        <div><span className="font-medium">{t("admin.bank_transfers.detail.customer")}:</span> {detail.buyerName}</div>
        {detail.awaitingSecondApproval && (
          <div><span className="rounded bg-amber-100 text-amber-800 text-xs px-2 py-0.5">{t("admin.bank_transfers.detail.second_approval_badge")}</span></div>
        )}
      </div>

      {/* Slip viewer */}
      <SlipViewer slipId={detail.latestSlipId} />

      {/* Approval actions */}
      <ApprovalActions detail={detail} onSuccess={handleSuccess} />

      {/* Toast */}
      {toast && (
        <div role="status" aria-live="polite" className="fixed bottom-4 right-4 rounded bg-primary text-primary-foreground px-4 py-2 text-sm shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
