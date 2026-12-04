// S-109: Responsive tests at 360px — AC8, EC5

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import React from "react";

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

const mockListCourses = vi.fn();
const mockGetCourse = vi.fn();
vi.mock("@/lib/courses/public", () => ({
  listPublicCourses: (...args: unknown[]) => mockListCourses(...args),
  getPublicCourse: (...args: unknown[]) => mockGetCourse(...args),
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
  description: "Description.",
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

function hasHorizontalOverflow(element: HTMLElement): boolean {
  return element.scrollWidth > element.clientWidth;
}

describe("Responsive layout at 360px", () => {
  beforeEach(() => {
    // Set viewport to 360px
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 360 });
    Object.defineProperty(document.documentElement, "clientWidth", {
      writable: true,
      configurable: true,
      value: 360,
    });
    mockListCourses.mockReset();
    mockGetCourse.mockReset();
  });

  it("/courses page: no horizontal overflow at 360px", async () => {
    mockListCourses.mockResolvedValue({ ok: true, data: { courses: [SAMPLE_COURSE] } });
    const { container } = render(await CoursesPage());
    expect(hasHorizontalOverflow(container)).toBe(false);
  });

  it("/courses page: grid switches to single column at mobile width", async () => {
    mockListCourses.mockResolvedValue({ ok: true, data: { courses: [SAMPLE_COURSE] } });
    const { container } = render(await CoursesPage());
    // At 360px the grid should use grid-cols-1
    const grid = container.querySelector(".grid-cols-1");
    expect(grid).toBeInTheDocument();
  });

  it("/courses/[slug] page: no horizontal overflow at 360px (EC5: long unbroken word)", async () => {
    mockGetCourse.mockResolvedValue({
      ok: true,
      data: { course: { ...SAMPLE_COURSE, description: "A".repeat(200) } },
    });
    const { container } = render(
      await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety" }) })
    );
    expect(hasHorizontalOverflow(container)).toBe(false);
  });

  it("/jobs page: no horizontal overflow at 360px", () => {
    const { container } = render(<JobsPage />);
    expect(hasHorizontalOverflow(container)).toBe(false);
  });
});
