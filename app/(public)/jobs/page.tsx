// S-109: /jobs placeholder page — AC5

import type { Metadata } from "next";
import { t } from "@/messages/en";
import { buildPageTitle, buildDescription, noindexMetadata } from "@/components/seo/metadata";

export async function generateMetadata(): Promise<Metadata> {
  return {
    ...noindexMetadata,
    title: buildPageTitle(t("jobs.page.title")),
    description: buildDescription(t("jobs.page.description")),
  };
}

const SAMPLE_CARDS = [
  { id: 1, title: t("jobs.sample.card.title"), company: t("jobs.sample.card.company"), location: t("jobs.sample.card.location") },
  { id: 2, title: t("jobs.sample.card.title"), company: t("jobs.sample.card.company"), location: t("jobs.sample.card.location") },
  { id: 3, title: t("jobs.sample.card.title"), company: t("jobs.sample.card.company"), location: t("jobs.sample.card.location") },
];

export default function JobsPage() {
  return (
    <main id="main-content" className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
      <h1 className="mb-4 text-3xl font-bold text-foreground sm:text-4xl">
        {t("jobs.page.heading")}
      </h1>
      <p className="mb-8 text-muted-foreground">{t("jobs.page.subtitle")}</p>

      {/* Three non-clickable sample cards (AC5) */}
      <ul className="list-none space-y-4">
        {SAMPLE_CARDS.map((card) => (
          <li
            key={card.id}
            className="rounded-lg border border-border bg-card p-4 shadow-sm"
            aria-label={t("jobs.sample.label")}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-semibold text-card-foreground">{card.title}</p>
                <p className="text-sm text-muted-foreground">{card.company}</p>
                <p className="text-sm text-muted-foreground">{card.location}</p>
              </div>
              <span className="inline-flex shrink-0 items-center rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                {t("jobs.sample.label")}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
