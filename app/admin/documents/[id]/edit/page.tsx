import { notFound, redirect } from "next/navigation";
import { getDocument } from "@/lib/admin/actions/documents";
import { listCategories } from "@/lib/articles/listCategories";
import AdminLoadError from "@/components/admin/AdminLoadError";
import { t } from "@/messages/en";
import { DocumentForm } from "@/components/admin/DocumentForm";

export const metadata = { robots: "noindex,nostore" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function EditDocumentPage({ params }: PageProps) {
  const { id } = await params;

  if (!UUID_RE.test(id)) notFound();

  const [docResult, categories] = await Promise.all([
    getDocument(id),
    listCategories(),
  ]);

  if (!docResult.ok) {
    if (docResult.code === "not_allowed") redirect("/admin");
    if (docResult.code === "not_found") notFound();
    return (
      <AdminLoadError
        heading={t("admin.documents.form_edit_title")}
        code={docResult.code}
        genericMessage={t("admin.documents.form_error_unknown")}
        retryHref={`/admin/documents/${id}/edit`}
      />
    );
  }

  return (
    <DocumentForm
      mode="edit"
      document={docResult.document}
      categories={categories}
    />
  );
}
