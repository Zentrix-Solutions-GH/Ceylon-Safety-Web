import { redirect } from "next/navigation";
import { getArticlePreview } from "@/lib/articles/getArticlePreview";
import type { ArticlePreviewData } from "@/types/article";
import { redirectIfAuthPending } from "../../redirectIfAuthPending";

/** Returns null when the check itself failed, so the page can offer a retry. */
export async function renderPreviewOrRedirect(id: string): Promise<ArticlePreviewData | null> {
  const result = await getArticlePreview(id);

  if (!result.ok) {
    if (result.code === "unknown") return null;
    redirectIfAuthPending(result.code);
    if (result.code === "not_allowed") redirect("/admin");
    redirect("/admin/articles");
  }

  return result.data;
}
