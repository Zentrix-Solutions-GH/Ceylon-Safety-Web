import type { Metadata } from "next";
import { t } from "@/messages/en";
import { buildPageTitle, buildDescription, buildCanonical, noindexMetadata } from "@/components/seo/metadata";
import { getContactCoachPage } from "@/lib/trainers/public";
import { renderArticleBody } from "@/lib/content/render";
import type { ArticleBody } from "@/types/article";
import ActivitySlideshow from "@/components/contact-coach/ActivitySlideshow";
import TrainerCard from "@/components/contact-coach/TrainerCard";
import EmptyState from "@/components/contact-coach/EmptyState";

// AC7: cached at most 60 seconds
export const revalidate = 60;

// AC5: noindex when no active trainers — generated dynamically
export async function generateMetadata(): Promise<Metadata> {
  const data = await getContactCoachPage();
  if (data.trainers.length === 0) {
    return { ...noindexMetadata };
  }
  return {
    title: buildPageTitle(t("nav.contact_coach")),
    description: buildDescription(t("contact_coach.meta.description")),
    alternates: { canonical: buildCanonical("/contact-coach") },
  };
}

export default async function ContactCoachPage() {
  const data = await getContactCoachPage();
  const { images, intro, trainers, services, companyContacts } = data;

  // AC5: Empty state
  if (trainers.length === 0) {
    return (
      <div className="container mx-auto px-4 py-8">
        <EmptyState companyContacts={companyContacts} />
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 py-8">
      {/* AC1: Heading */}
      <div className="mb-8 text-center">
        <h1 className="text-4xl font-bold text-gray-900 dark:text-gray-100">
          {t("contact_coach.heading")}
        </h1>
        <p className="mt-2 text-lg text-gray-600 dark:text-gray-400">
          {t("contact_coach.subheading")}
        </p>
      </div>

      {/* AC1: Activity slideshow — only if images exist */}
      {images.length > 0 && (
        <div className="mb-10">
          <ActivitySlideshow images={images} />
        </div>
      )}

      {/* AC1: Intro rich text — only if intro exists and body is non-null */}
      {intro?.body != null && (
        <div className="mb-10 prose prose-gray max-w-none dark:prose-invert">
          {renderArticleBody(intro.body as ArticleBody)}
        </div>
      )}

      {/* AC1: Trainer cards */}
      <div className="mb-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {trainers.map((trainer) => (
          <TrainerCard key={trainer.id} trainer={trainer} />
        ))}
      </div>

      {/* AC1: Services rich text — only if services exists and body is non-null */}
      {services?.body != null && (
        <div className="mb-10 prose prose-gray max-w-none dark:prose-invert">
          {renderArticleBody(services.body as ArticleBody)}
        </div>
      )}

      {/* AC1: Closing line */}
      <p className="text-center text-gray-700 dark:text-gray-300">
        {t("contact_coach.closing")}
      </p>
    </div>
  );
}
