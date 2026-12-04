import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { requireActiveAccount } from "@/lib/auth/server";
import { getDownloadPageData } from "@/lib/downloads/claim";
import { t } from "@/messages/en";
import DownloadClient from "./DownloadClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: t("download.page_title"),
  robots: { index: false },
};

interface Props {
  params: Promise<{ orderItemId: string }>;
}

export default async function DownloadPage({ params }: Props) {
  const { orderItemId } = await params;

  const auth = await requireActiveAccount();
  if (!auth.ok) {
    redirect(`/sign-in?next=${encodeURIComponent(`/download/${orderItemId}`)}`);
    return;
  }

  const result = await getDownloadPageData({ orderItemId, userId: auth.user.id });
  if (!result.ok || !result.data) notFound();

  const pageData = result.data;

  return (
    <div className="mx-auto max-w-lg px-4 py-12">
      <h1 className="mb-1 text-2xl font-semibold">{t("download.heading")}</h1>
      <p className="mb-6 text-lg font-medium">{pageData.titleSnapshot}</p>
      {pageData.language && (
        <p className="mb-6 text-sm text-muted-foreground">{pageData.language}</p>
      )}
      <p className="mb-6 rounded-md border bg-muted px-4 py-3 text-sm font-medium">
        {t("download.one_time_warning")}
      </p>
      <DownloadClient pageData={pageData} orderItemId={orderItemId} />
    </div>
  );
}
