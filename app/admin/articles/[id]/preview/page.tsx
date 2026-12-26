import type { Metadata } from "next";
import AdminLoadError from "@/components/admin/AdminLoadError";
import { t } from "@/messages/en";
import { renderPreviewOrRedirect } from "./renderPreviewOrRedirect";
import PreviewPageInner from "./PreviewPageInner";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export const fetchCache = "force-no-store";

export default async function ArticlePreviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const data = await renderPreviewOrRedirect(id);
  if (!data) {
    return (
      <AdminLoadError
        heading={t("admin.articles.page_title")}
        code="unknown"
        genericMessage={t("admin.articles.error_article")}
        retryHref={`/admin/articles/${id}/preview`}
      />
    );
  }
  return <PreviewPageInner data={data} />;
}
