import { redirect } from "next/navigation";
import { listCategories } from "@/lib/articles/listCategories";
import { requireStaff } from "@/lib/auth/server";
import { staffRefusal } from "@/lib/auth/staff-refusal";
import AdminLoadError from "@/components/admin/AdminLoadError";
import { DocumentForm } from "@/components/admin/DocumentForm";
import { t } from "@/messages/en";

export const metadata = { robots: "noindex,nostore" };

export default async function NewDocumentPage() {
  const auth = await requireStaff("documents.*");
  if (!auth.ok) {
    const code = staffRefusal(auth.code);
    if (code === "not_allowed") redirect("/admin");
    return (
      <AdminLoadError
        heading={t("admin.documents.form_new_title")}
        code={code}
        genericMessage={t("admin.documents.form_error_unknown")}
        retryHref="/admin/documents/new"
      />
    );
  }

  const categories = await listCategories();
  return <DocumentForm mode="create" categories={categories} />;
}
