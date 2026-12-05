// S-109: /courses listing page — AC1, AC4, AC6

import type { Metadata } from "next";
import Link from "next/link";
import { listPublicCourses } from "@/lib/courses/public";
import CourseCard from "@/components/courses/CourseCard";
import { t } from "@/messages/en";
import { buildPageTitle, buildDescription, buildCanonical } from "@/components/seo/metadata";

export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: buildPageTitle(t("courses.page.title")),
    description: buildDescription(t("courses.page.description")),
    alternates: { canonical: buildCanonical("/courses") },
    robots: { index: true, follow: true },
  };
}

export default async function CoursesPage() {
  const result = await listPublicCourses();
  const courses = result.ok ? result.data.courses : [];

  return (
    <main id="main-content" className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <h1 className="mb-8 text-2xl font-bold text-foreground sm:text-3xl">
        {t("courses.page.title")}
      </h1>

      {courses.length === 0 ? (
        <div className="flex flex-col items-start gap-4">
          <p className="text-muted-foreground">{t("courses.empty.message")}</p>
          <Link
            href="/articles"
            className="text-primary underline underline-offset-4 hover:text-primary/80"
          >
            {t("courses.empty.articles_link")}
          </Link>
        </div>
      ) : (
        <ul className="grid list-none grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((course) => (
            <li key={course.id}>
              <CourseCard course={course} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
