import { redirect } from "next/navigation";
import { listAuthors } from "@/lib/authors/actions/listAuthors";
import AdminLoadError from "@/components/admin/AdminLoadError";
import { t } from "@/messages/en";
import AuthorsPageClient from "./AuthorsPageClient";

export default async function AdminAuthorsPage() {
  const result = await listAuthors({ includeInactive: true });

  if (!result.ok) {
    if (result.code === "not_allowed") redirect("/admin");
    return (
      <AdminLoadError
        heading={t("admin.authors.page_title")}
        code={result.code}
        genericMessage={t("admin.authors.error_generic")}
        retryHref="/admin/authors"
      />
    );
  }

  return <AuthorsPageClient initialAuthors={result.authors} />;
}
