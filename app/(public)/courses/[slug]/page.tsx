// S-109: /courses/[slug] course detail page — AC2, AC3, EC1, EC2, EC3, EC4

import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { getPublicCourse } from "@/lib/courses/public";
import { t } from "@/messages/en";
import { publicConfig } from "@/lib/config.public";
import { buildPageTitle, buildDescription, buildCanonical } from "@/components/seo/metadata";
import type { PublicCourse } from "@/types/course";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export const revalidate = 60;

/** Slug must be 1-120 chars, lowercase alphanumeric + hyphens only. */
function isValidSlug(slug: string): boolean {
  return /^[a-zA-Z0-9-]{1,120}$/.test(slug);
}

function formatPrice(course: PublicCourse): string {
  if (course.pricing_type === "free") return t("courses.price.free");
  if (course.pricing_type === "enquire") return t("courses.price.on_request");
  if (course.price_cents != null) {
    const lkr = course.price_cents / 100;
    return t("courses.price.paid", { amount: lkr.toLocaleString("en-LK") });
  }
  return t("courses.price.on_request");
}

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return t("courses.duration", { hours: String(h), minutes: String(m) });
  if (h > 0) return t("courses.duration.hours_only", { hours: String(h) });
  return t("courses.duration.minutes_only", { minutes: String(m) });
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  if (!isValidSlug(slug)) return { title: buildPageTitle(t("courses.page.title")) };
  const result = await getPublicCourse(slug);
  if (!result.ok || !("course" in result.data)) {
    return { title: buildPageTitle(t("courses.page.title")) };
  }
  const { course } = result.data;
  return {
    title: buildPageTitle(course.title),
    description: buildDescription(course.description),
    alternates: { canonical: buildCanonical(`/courses/${slug}`) },
    robots: { index: true, follow: true },
  };
}

export default async function CourseSlugPage({ params }: PageProps) {
  const { slug } = await params;

  // Validate slug before hitting the database (P1: skip getPublicCourse on invalid input)
  if (!isValidSlug(slug)) {
    notFound();
  }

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
      {/* Back link — visible text is sufficient; no aria-label needed */}
      <Link
        href="/courses"
        className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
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

      {/* Optional metadata row — EC1: only rendered when set */}
      <div className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        {course.level && <span>{course.level}</span>}
        {course.lesson_count != null && course.lesson_count > 0 && (
          <span>{t("courses.lessons", { count: String(course.lesson_count) })}</span>
        )}
        {course.duration_minutes != null && course.duration_minutes > 0 && (
          <span>{formatDuration(course.duration_minutes)}</span>
        )}
      </div>

      {/* Price — EC2 */}
      <p className="mb-6 text-base font-semibold text-foreground">{formatPrice(course)}</p>

      {/* Coming soon notice — AC2 */}
      <div className="mb-6 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 dark:border-amber-700 dark:bg-amber-950">
        <p className="text-sm text-amber-800 dark:text-amber-200">
          {t("courses.detail.not_open_yet")}
        </p>
      </div>

      {/* Description — plain text with paragraphs; use stable key (first 40 chars + index) */}
      <div className="mb-6 space-y-3 break-words text-foreground">
        {course.description.split("\n\n").map((para, i) => (
          <p key={`${i}-${para.slice(0, 40)}`}>{para}</p>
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
