// S-109: /courses/[slug] course detail page — AC2, AC3, EC3, EC4

import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { getPublicCourse } from "@/lib/courses/public";
import { t } from "@/messages/en";
import { publicConfig } from "@/lib/config.public";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export const revalidate = 60;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const result = await getPublicCourse(slug);
  if (!result.ok || !("course" in result.data)) {
    return { title: t("courses.page.title") };
  }
  return {
    title: result.data.course.title,
    description: result.data.course.description.slice(0, 160),
    robots: { index: true, follow: true },
  };
}

export default async function CourseSlugPage({ params }: PageProps) {
  const { slug } = await params;
  const result = await getPublicCourse(slug);

  if (!result.ok) {
    notFound();
  }

  if ("redirect" in result.data) {
    permanentRedirect(result.data.redirect);
  }

  const { course } = result.data;
  const thumbnailSrc = course.thumbnail_key
    ? `${publicConfig.mediaCdnUrl}/${course.thumbnail_key}`
    : null;

  return (
    <main id="main-content" className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
      {/* Back link */}
      <Link
        href="/courses"
        className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        aria-label={t("courses.detail.back_link_text")}
      >
        {t("courses.detail.back_link_text")}
      </Link>

      {/* Thumbnail */}
      {thumbnailSrc && (
        <div className="relative mb-6 aspect-video w-full overflow-hidden rounded-lg bg-muted">
          <Image
            src={thumbnailSrc}
            alt={course.title}
            fill
            sizes="(max-width: 1024px) 100vw, 896px"
            className="object-cover"
          />
        </div>
      )}

      {/* Category */}
      {course.category_name && (
        <p className="mb-2 text-sm font-medium uppercase tracking-wide text-muted-foreground">
          {course.category_name}
        </p>
      )}

      {/* Title */}
      <h1 className="mb-4 text-2xl font-bold text-foreground sm:text-3xl">{course.title}</h1>

      {/* Coming soon notice — AC2 */}
      <div className="mb-6 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 dark:border-amber-700 dark:bg-amber-950">
        <p className="text-sm text-amber-800 dark:text-amber-200">
          {t("courses.detail.not_open_yet")}
        </p>
      </div>

      {/* Description — plain text with paragraphs */}
      <div className="mb-6 space-y-3 overflow-wrap-anywhere break-words text-foreground">
        {course.description.split("\n\n").map((para, i) => (
          <p key={i}>{para}</p>
        ))}
      </div>

      {/* Coach link — AC2 */}
      <Link
        href="/contact-coach"
        className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t("courses.detail.coach_link_text")}
      </Link>
    </main>
  );
}
