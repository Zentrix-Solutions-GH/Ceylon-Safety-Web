// S-109: CourseCard component — AC1, EC1, EC2

import Link from "next/link";
import Image from "next/image";
import { publicConfig } from "@/lib/config.public";
import { t } from "@/messages/en";
import type { PublicCourse } from "@/types/course";

interface CourseCardProps {
  course: PublicCourse;
}

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return t("courses.duration", { hours: String(h), minutes: String(m) });
  if (h > 0) return t("courses.duration.hours_only", { hours: String(h) });
  return t("courses.duration.minutes_only", { minutes: String(m) });
}

function formatPrice(course: PublicCourse): string {
  if (course.pricing_type === "free") return t("courses.price.free");
  if (course.pricing_type === "enquire") return t("courses.price.on_request");
  // paid
  if (course.price_cents != null) {
    const lkr = course.price_cents / 100;
    return t("courses.price.paid", { amount: lkr.toLocaleString("en-LK") });
  }
  return t("courses.price.on_request");
}

export default function CourseCard({ course }: CourseCardProps) {
  const thumbnailSrc = course.thumbnail_key
    ? `${publicConfig.mediaCdnUrl}/${course.thumbnail_key}`
    : null;

  return (
    <Link
      href={`/courses/${course.slug}`}
      className="group flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-sm transition hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {/* Thumbnail */}
      <div className="relative aspect-video w-full overflow-hidden bg-muted">
        {thumbnailSrc ? (
          <Image
            src={thumbnailSrc}
            alt={course.title}
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
            className="object-cover"
          />
        ) : (
          <div
            aria-label={course.title}
            role="img"
            className="flex h-full w-full items-center justify-center text-muted-foreground"
          />
        )}
      </div>

      {/* Body */}
      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="line-clamp-2 text-base font-semibold leading-snug text-card-foreground">
          {course.title}
        </h3>

        {/* Optional metadata */}
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {course.level && <span>{course.level}</span>}
          {course.lesson_count != null && course.lesson_count > 0 && (
            <span>{t("courses.lessons", { count: String(course.lesson_count) })}</span>
          )}
          {course.duration_minutes != null && course.duration_minutes > 0 && (
            <span>{formatDuration(course.duration_minutes)}</span>
          )}
        </div>

        {/* Price */}
        <p className="text-sm font-medium text-foreground">{formatPrice(course)}</p>

        {/* Coming soon badge — always shown (AC1) */}
        <span className="inline-flex w-fit items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900 dark:text-amber-200">
          {t("courses.coming_soon.label")}
        </span>
      </div>
    </Link>
  );
}
