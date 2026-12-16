// S-097: Admin bank transfer detail — AC3–AC8
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getBankTransferDetail } from "@/lib/admin/actions/bank-transfers";
import { t } from "@/messages/en";
import BankTransferDetailClient from "./BankTransferDetailClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `${t("admin.bank_transfers.detail.heading")} — CeylonSafety Admin`,
  robots: { index: false, follow: false },
};

export default async function AdminBankTransferDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const result = await getBankTransferDetail(id);
  if (!result.ok) {
    if (result.code === "not_allowed") notFound();
    if (result.code === "not_found") notFound();
    return (
      <div>
        <h1 className="mb-6 text-2xl font-semibold">{t("admin.bank_transfers.detail.heading")}</h1>
        <p className="text-destructive py-8 text-center">{t("admin.bank_transfers.detail.load_error")}</p>
      </div>
    );
  }
  const detail = result.data!;
  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">{t("admin.bank_transfers.detail.heading")}</h1>
      <BankTransferDetailClient detail={detail} />
    </div>
  );
}
