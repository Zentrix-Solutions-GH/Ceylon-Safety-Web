import { notFound, redirect } from "next/navigation";
import { getArticleForEdit } from "@/lib/articles/getArticleForEdit";
import { listAuthors } from "@/lib/authors/actions/listAuthors";
import { listCategories } from "@/lib/articles/listCategories";
import AdminLoadError from "@/components/admin/AdminLoadError";
import ArticleEditor from "@/components/admin/ArticleEditor/index";
import { t } from "@/messages/en";
import { redirectIfAuthPending } from "../../redirectIfAuthPending";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function ArticleEditPage({ params }: PageProps) {
  const { id } = await params;

  const [articleResult, authorsResult, categories] = await Promise.all([
    getArticleForEdit(id),
    listAuthors({ includeInactive: true }),
    listCategories(),
  ]);

  // The check or the load itself failed: neither a denial nor a missing article.
  const result = articleResult.ok ? authorsResult : articleResult;
  if (!result.ok && result.code === "unknown") {
    return (
      <AdminLoadError
        heading={t("admin.articles.page_title")}
        code="unknown"
        genericMessage={t("admin.articles.error_article")}
        retryHref={`/admin/articles/${id}/edit`}
      />
    );
  }

  if (!articleResult.ok) {
    if (articleResult.code === "not_found") notFound();
    redirectIfAuthPending(articleResult.code);
    redirect("/admin/articles");
  }

  if (!authorsResult.ok) {
    redirect("/admin/articles");
  }

  return (
    <ArticleEditor
      initialData={articleResult.data}
      authors={authorsResult.authors}
      categories={categories}
    />
  );
}
