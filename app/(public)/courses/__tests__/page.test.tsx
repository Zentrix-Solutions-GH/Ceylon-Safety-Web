// S-109: /courses page tests — AC1, AC4, AC6

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";

vi.mock("@/lib/config.public", () => ({
  publicConfig: {
    mediaCdnUrl: "https://cdn.test",
    supabaseUrl: "https://test.supabase.co",
    supabaseAnonKey: "anon",
    appUrl: "https://ceylonsafety.com",
  },
}));

const mockListPublicCourses = vi.fn();
vi.mock("@/lib/courses/public", () => ({
  listPublicCourses: (...args: unknown[]) => mockListPublicCourses(...args),
  getPublicCourse: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href }, children),
}));

vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) =>
    React.createElement("img", { src, alt }),
}));

vi.mock("@/components/courses/CourseCard", () => ({
  default: ({ course }: { course: { slug: string; title: string } }) =>
    React.createElement("div", { "data-testid": `course-card-${course.slug}` }, course.title),
}));

import CoursesPage, { generateMetadata, revalidate } from "../page";
import type { PublicCourse } from "@/types/course";

const makeCourse = (overrides: Partial<PublicCourse> = {}): PublicCourse => ({
  id: "1",
  slug: "fire-safety-basics",
  title: "Fire Safety Basics",
  description: "Fire safety description.",
  level: "Beginner",
  lesson_count: 10,
  duration_minutes: 120,
  pricing_type: "free",
  price_cents: null,
  category_name: "Fire Safety",
  thumbnail_key: "courses/fire.jpg",
  locale: "en",
  translation_group_id: "tg-1",
  is_coming_soon: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  deleted_at: null,
  ...overrides,
});

const SAMPLE_COURSES: PublicCourse[] = [
  makeCourse({ id: "1", slug: "fire-safety-basics", title: "Fire Safety Basics" }),
  makeCourse({ id: "2", slug: "first-aid", title: "First Aid", pricing_type: "paid", price_cents: 50000 }),
];

describe("/courses page", () => {
  beforeEach(() => {
    mockListPublicCourses.mockReset();
  });

  it("renders a grid with one column class for mobile layout", async () => {
    mockListPublicCourses.mockResolvedValue({ ok: true, data: { courses: SAMPLE_COURSES } });
    const { container } = render(await CoursesPage());
    const grid = container.querySelector(".grid-cols-1");
    expect(grid).toBeInTheDocument();
  });

  it("renders a grid with three column class for desktop layout", async () => {
    mockListPublicCourses.mockResolvedValue({ ok: true, data: { courses: SAMPLE_COURSES } });
    const { container } = render(await CoursesPage());
    // Should have a grid container that specifies lg:grid-cols-3 (desktop)
    const grid = container.querySelector('[class*="lg:grid-cols-3"]') ??
      container.querySelector('[class*="grid-cols-3"]');
    expect(grid).toBeInTheDocument();
  });

  it("renders a CourseCard for each course from the API", async () => {
    mockListPublicCourses.mockResolvedValue({ ok: true, data: { courses: SAMPLE_COURSES } });
    render(await CoursesPage());
    expect(screen.getByTestId("course-card-fire-safety-basics")).toBeInTheDocument();
    expect(screen.getByTestId("course-card-first-aid")).toBeInTheDocument();
  });

  it("renders empty state message when no courses", async () => {
    mockListPublicCourses.mockResolvedValue({ ok: true, data: { courses: [] } });
    render(await CoursesPage());
    expect(screen.getByText(/Courses are coming soon/i)).toBeInTheDocument();
  });

  it("renders link to /articles in empty state", async () => {
    mockListPublicCourses.mockResolvedValue({ ok: true, data: { courses: [] } });
    render(await CoursesPage());
    const link = screen.getByRole("link", { name: /articles/i });
    expect(link).toHaveAttribute("href", "/articles");
  });

  it("exports revalidate of 60 seconds (AC6: cached at most 60 seconds)", () => {
    expect(revalidate).toBe(60);
  });

  it("generateMetadata returns a title", async () => {
    const meta = await generateMetadata();
    expect(meta.title).toBeTruthy();
  });

  it("generateMetadata sets robots.index to true", async () => {
    const meta = await generateMetadata();
    expect((meta as { robots?: { index?: boolean } }).robots?.index).toBe(true);
  });

  it("generateMetadata includes a description", async () => {
    const meta = await generateMetadata();
    expect((meta as { description?: string }).description).toBeTruthy();
  });
});
