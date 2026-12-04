// S-109: Accessibility tests — AC8

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import React from "react";
import axe from "axe-core";

vi.mock("@/lib/config.public", () => ({
  publicConfig: {
    mediaCdnUrl: "https://cdn.test",
    supabaseUrl: "https://test.supabase.co",
    supabaseAnonKey: "anon",
    appUrl: "https://ceylonsafety.com",
  },
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href }, children),
}));

vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) =>
    React.createElement("img", { src, alt }),
}));

const mockListPublicCourses = vi.fn();
const mockGetPublicCourse = vi.fn();
vi.mock("@/lib/courses/public", () => ({
  listPublicCourses: (...args: unknown[]) => mockListPublicCourses(...args),
  getPublicCourse: (...args: unknown[]) => mockGetPublicCourse(...args),
}));

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  permanentRedirect: (url: string): never => { throw new Error(`NEXT_REDIRECT:${url}`); },
}));

vi.mock("@/components/courses/CourseCard", () => ({
  default: ({ course }: { course: { slug: string; title: string } }) =>
    React.createElement("div", { "data-testid": `course-card-${course.slug}` }, course.title),
}));

import CoursesPage from "@/app/(public)/courses/page";
import CourseSlugPage from "@/app/(public)/courses/[slug]/page";
import JobsPage from "@/app/(public)/jobs/page";
import type { PublicCourse } from "@/types/course";

const SAMPLE_COURSE: PublicCourse = {
  id: "1",
  slug: "fire-safety",
  title: "Fire Safety",
  description: "Description of the course.",
  level: "Beginner",
  lesson_count: 5,
  duration_minutes: 60,
  pricing_type: "free",
  price_cents: null,
  category_name: "Fire Safety",
  thumbnail_key: null,
  locale: "en",
  translation_group_id: "tg-1",
  is_coming_soon: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  deleted_at: null,
};

function getCriticalOrSerious(violations: axe.Result[]) {
  return violations.filter((v) => v.impact === "critical" || v.impact === "serious");
}

describe("Accessibility (axe-core)", () => {
  beforeEach(() => {
    mockListPublicCourses.mockReset();
    mockGetPublicCourse.mockReset();
  });

  it("/courses page: zero critical/serious a11y violations", async () => {
    mockListPublicCourses.mockResolvedValue({ ok: true, data: { courses: [SAMPLE_COURSE] } });
    const { container } = render(await CoursesPage());
    const results = await axe.run(container);
    const serious = getCriticalOrSerious(results.violations);
    expect(serious).toHaveLength(0);
  });

  it("/courses page empty state: zero critical/serious a11y violations", async () => {
    mockListPublicCourses.mockResolvedValue({ ok: true, data: { courses: [] } });
    const { container } = render(await CoursesPage());
    const results = await axe.run(container);
    const serious = getCriticalOrSerious(results.violations);
    expect(serious).toHaveLength(0);
  });

  it("/courses/[slug] page: zero critical/serious a11y violations", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course: SAMPLE_COURSE } });
    const { container } = render(
      await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety" }) })
    );
    const results = await axe.run(container);
    const serious = getCriticalOrSerious(results.violations);
    expect(serious).toHaveLength(0);
  });

  it("/jobs page: zero critical/serious a11y violations", async () => {
    const { container } = render(<JobsPage />);
    const results = await axe.run(container);
    const serious = getCriticalOrSerious(results.violations);
    expect(serious).toHaveLength(0);
  });
});
