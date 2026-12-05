import { t } from "@/messages/en";
import { renderArticleBody } from "@/lib/content/render";
import type { PageWithRevision } from "@/types/page";
import type { ArticleBody } from "@/types/article";

interface Props {
  page: PageWithRevision;
}

function formatDate(isoDate: string): string {
  const d = new Date(isoDate);
  if (isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat("en-LK", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Colombo",
  }).format(d);
}

export default function LegalPageContent({ page }: Props) {
  return (
    <article>
      <h1 className="text-3xl font-bold mb-2">{page.title}</h1>
      <p className="text-sm text-muted-foreground mb-8">
        {t("legal.last_updated")} {formatDate(page.publishedAt)}
      </p>
      <div className="prose dark:prose-invert max-w-none">
        {renderArticleBody(page.body as unknown as ArticleBody)}
      </div>
    </article>
  );
}
