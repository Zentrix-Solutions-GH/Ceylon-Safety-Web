// S-097: Admin bank transfer detail — AC3–AC8
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getBankTransferDetail } from "@/lib/admin/actions/bank-transfers";
import { t } from "@/messages/en";
import AdminLoadError from "@/components/admin/AdminLoadError";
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
      <AdminLoadError
        heading={t("admin.bank_transfers.detail.heading")}
        code={result.code}
        genericMessage={t("admin.bank_transfers.detail.load_error")}
        retryHref={`/admin/bank-transfers/${id}`}
      />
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
