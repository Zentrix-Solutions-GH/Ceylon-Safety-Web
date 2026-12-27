import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth/server";
import { staffRefusal } from "@/lib/auth/staff-refusal";
import AdminLoadError from "@/components/admin/AdminLoadError";
import AuthorForm from "@/components/admin/AuthorForm";
import { t } from "@/messages/en";

export default async function NewAuthorPage() {
  const auth = await requireStaff("authors.*");
  if (!auth.ok) {
    const code = staffRefusal(auth.code);
    if (code === "not_allowed") redirect("/admin");
    return (
      <AdminLoadError
        heading={t("admin.authors.new_page_title")}
        code={code}
        genericMessage={t("errors.unknown")}
        retryHref="/admin/authors/new"
      />
    );
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t("admin.authors.new_page_title")}</h1>
      <AuthorForm />
    </div>
  );
}
