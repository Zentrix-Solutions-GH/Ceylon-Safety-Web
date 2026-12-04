"use client";
import * as React from "react";
import Link from "next/link";
import { t } from "@/messages/en";
import DataTable, { type Column } from "@/components/admin/DataTable";
import type { BankQueueItem } from "@/types/bank-slip";

// format cents to LKR
function formatLkr(cents: number) {
  return t("admin.bank_transfers.amount_lkr").replace("{amount}", (cents / 100).toLocaleString("en-LK"));
}
function formatDate(iso: string) {
  try {
    return new Intl.DateTimeFormat("en-LK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Colombo" }).format(new Date(iso));
  } catch { return iso; }
}

const columns: Column<BankQueueItem>[] = [
  { key: "orderNumber", header: t("admin.bank_transfers.table.order"), render: (r) => <Link href={`/admin/bank-transfers/${r.orderId}`} className="text-primary underline">{r.orderNumber}</Link> },
  { key: "buyerName",   header: t("admin.bank_transfers.table.customer"), render: (r) => r.buyerName },
  { key: "amount",      header: t("admin.bank_transfers.table.amount"), render: (r) => formatLkr(r.amountCents) },
  { key: "uploaded",    header: t("admin.bank_transfers.table.uploaded"), render: (r) => formatDate(r.latestSlipUploadedAt) },
  { key: "status",      header: t("admin.bank_transfers.table.status"), render: (r) => r.awaitingSecondApproval ? t("admin.bank_transfers.status.second_approval") : t("admin.bank_transfers.status.pending") },
  { key: "action",      header: t("admin.bank_transfers.table.action"), render: (r) => <Link href={`/admin/bank-transfers/${r.orderId}`} className="underline text-sm">{t("admin.bank_transfers.detail.heading")}</Link> },
];

type Tab = "pending" | "second" | "all";

interface Props { pending: BankQueueItem[]; secondApproval: BankQueueItem[]; }

export default function BankTransfersListClient({ pending, secondApproval }: Props) {
  const [tab, setTab] = React.useState<Tab>("pending");
  const all = [...pending, ...secondApproval];
  const rows = tab === "pending" ? pending : tab === "second" ? secondApproval : all;

  return (
    <div>
      <div role="tablist" className="flex gap-2 mb-4">
        {(["pending", "second", "all"] as Tab[]).map((t_) => (
          <button
            key={t_}
            role="tab"
            aria-selected={tab === t_}
            onClick={() => setTab(t_)}
            className={`px-3 py-1.5 rounded text-sm font-medium border ${tab === t_ ? "bg-primary text-primary-foreground" : "bg-background"}`}
          >
            {t_ === "pending" ? t("admin.bank_transfers.tab.pending") :
             t_ === "second"  ? t("admin.bank_transfers.tab.second_approval") :
             t("admin.bank_transfers.tab.all")}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="text-muted-foreground py-8 text-center">{t("admin.bank_transfers.empty")}</p>
      ) : (
        <DataTable columns={columns} rows={rows} getRowKey={(r) => r.orderId} />
      )}
    </div>
  );
}
