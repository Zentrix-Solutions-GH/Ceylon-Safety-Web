// S-097: Admin bank transfers queue — AC1, AC2, AC8
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getBankTransferQueue } from "@/lib/admin/actions/bank-transfers";
import { t } from "@/messages/en";
import BankTransfersListClient from "./BankTransfersListClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `${t("admin.bank_transfers.page_title")} — CeylonSafety Admin`,
  robots: { index: false, follow: false },
};

export default async function AdminBankTransfersPage() {
  const result = await getBankTransferQueue();
  if (!result.ok) {
    if (result.code === "not_allowed") notFound();
    return (
      <div>
        <h1 className="mb-6 text-2xl font-semibold">{t("admin.bank_transfers.heading")}</h1>
        <p className="text-destructive py-8 text-center">{t("admin.bank_transfers.load_error")}</p>
      </div>
    );
  }
  const { pending, secondApproval } = result.data!;
  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">{t("admin.bank_transfers.heading")}</h1>
      <BankTransfersListClient pending={pending} secondApproval={secondApproval} />
    </div>
  );
}
