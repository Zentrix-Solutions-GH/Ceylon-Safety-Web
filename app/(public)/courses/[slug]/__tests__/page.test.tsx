// S-109: /courses/[slug] page tests — AC2, AC3, EC1, EC2, EC3, EC4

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

const mockGetPublicCourse = vi.fn();
vi.mock("@/lib/courses/public", () => ({
  listPublicCourses: vi.fn(),
  getPublicCourse: (...args: unknown[]) => mockGetPublicCourse(...args),
}));

const mockNotFound = vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); });
const mockPermanentRedirect = vi.fn((url: string): never => { throw new Error(`NEXT_REDIRECT:${url}`); });
vi.mock("next/navigation", () => ({
  notFound: () => mockNotFound(),
  permanentRedirect: (url: string) => mockPermanentRedirect(url),
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href }, children),
}));

vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) =>
    React.createElement("img", { src, alt }),
}));

import CourseSlugPage, { generateMetadata } from "../page";
import { makeCourse } from "@/app/__tests__/fixtures/course";

const FULL_COURSE = makeCourse({
  description: "Learn the fundamentals of fire safety.\n\nSecond paragraph here.",
});

describe("/courses/[slug] page", () => {
  beforeEach(() => {
    mockGetPublicCourse.mockReset();
    mockNotFound.mockClear();
    mockPermanentRedirect.mockClear();
  });

  it("renders the course thumbnail", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course: FULL_COURSE } });
    render(await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety-basics" }) }));
    expect(screen.getByAltText("Fire Safety Basics")).toBeInTheDocument();
  });

  it("renders the course title", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course: FULL_COURSE } });
    render(await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety-basics" }) }));
    expect(screen.getByRole("heading", { name: /Fire Safety Basics/i })).toBeInTheDocument();
  });

  it("renders the category name", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course: FULL_COURSE } });
    render(await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety-basics" }) }));
    expect(screen.getAllByText(/Fire Safety/i).length).toBeGreaterThanOrEqual(1);
  });

  it("renders the course description as plain text", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course: FULL_COURSE } });
    render(await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety-basics" }) }));
    expect(screen.getByText(/Learn the fundamentals of fire safety/i)).toBeInTheDocument();
  });

  it("renders 'This course is not open yet' message (AC2 wording)", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course: FULL_COURSE } });
    render(await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety-basics" }) }));
    expect(screen.getByText(/This course is not open yet/i)).toBeInTheDocument();
  });

  it("renders 'It will be available in a later version' continuation", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course: FULL_COURSE } });
    render(await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety-basics" }) }));
    expect(screen.getByText(/available in a later version/i)).toBeInTheDocument();
  });

  it("renders 'Ask a coach about training' link to /contact-coach", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course: FULL_COURSE } });
    render(await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety-basics" }) }));
    const link = screen.getByRole("link", { name: /Ask a coach about training/i });
    expect(link).toHaveAttribute("href", "/contact-coach");
  });

  it("renders 'Back to courses' link", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course: FULL_COURSE } });
    render(await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety-basics" }) }));
    const link = screen.getByRole("link", { name: /Back to courses/i });
    expect(link).toHaveAttribute("href", "/courses");
  });

  it("does NOT render a buy button", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course: FULL_COURSE } });
    render(await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety-basics" }) }));
    expect(screen.queryByRole("button", { name: /buy|purchase|enrol/i })).not.toBeInTheDocument();
  });

  it("does NOT render a 'notify me' element", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course: FULL_COURSE } });
    render(await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety-basics" }) }));
    expect(screen.queryByText(/notify me/i)).not.toBeInTheDocument();
  });

  it("does NOT render a promo video element", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course: FULL_COURSE } });
    render(await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety-basics" }) }));
    expect(document.querySelector("video, iframe")).not.toBeInTheDocument();
  });

  it("calls permanentRedirect when API returns a redirect (EC3)", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { redirect: "/courses/new-slug" } });
    await expect(
      CourseSlugPage({ params: Promise.resolve({ slug: "old-slug" }) })
    ).rejects.toThrow("NEXT_REDIRECT:/courses/new-slug");
    expect(mockPermanentRedirect).toHaveBeenCalledWith("/courses/new-slug");
  });

  it("calls notFound when API returns not_found (EC4)", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: false, code: "not_found" });
    await expect(
      CourseSlugPage({ params: Promise.resolve({ slug: "ghost-course" }) })
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("calls notFound for a draft/deleted course", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: false, code: "not_found" });
    await expect(
      CourseSlugPage({ params: Promise.resolve({ slug: "draft-course" }) })
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  // P1: validate slug BEFORE calling getPublicCourse for invalid input
  it("calls notFound without calling getPublicCourse for an invalid slug", async () => {
    await expect(
      CourseSlugPage({ params: Promise.resolve({ slug: "a".repeat(200) }) })
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockGetPublicCourse).not.toHaveBeenCalled();
  });

  it("generateMetadata returns a title for a valid course", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course: FULL_COURSE } });
    const meta = await generateMetadata({ params: Promise.resolve({ slug: "fire-safety-basics" }) });
    expect((meta as { title?: string }).title).toBeTruthy();
  });

  // P1: EC1 — optional fields (level, lesson_count, duration_minutes all null)
  it("EC1: renders correctly when level, lessons, and duration are all null", async () => {
    const minimalCourse = makeCourse({ level: null, lesson_count: null, duration_minutes: null });
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course: minimalCourse } });
    render(await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety-basics" }) }));
    // Page must render without crashing
    expect(screen.getByRole("heading", { name: /Fire Safety Basics/i })).toBeInTheDocument();
    // No false metadata values
    expect(screen.queryByText(/Beginner|Intermediate|Advanced/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/lessons/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/\d+\s*(hours|min)/i)).not.toBeInTheDocument();
  });

  it("EC1: does not show '0 lessons' when lesson_count is 0", async () => {
    const course = makeCourse({ lesson_count: 0 });
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course } });
    render(await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety-basics" }) }));
    expect(screen.queryByText(/0 lessons/i)).not.toBeInTheDocument();
  });

  // P1: EC2 — pricing variants on detail page
  it("EC2: renders 'Free' when pricing_type is 'free'", async () => {
    const course = makeCourse({ pricing_type: "free", price_cents: null });
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course } });
    render(await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety-basics" }) }));
    expect(screen.getByText(/^Free$/i)).toBeInTheDocument();
  });

  it("EC2: renders 'Price on request' when pricing_type is 'enquire'", async () => {
    const course = makeCourse({ pricing_type: "enquire", price_cents: null });
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course } });
    render(await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety-basics" }) }));
    expect(screen.getByText(/Price on request/i)).toBeInTheDocument();
  });

  it("EC2: renders LKR amount when pricing_type is 'paid'", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course: FULL_COURSE } });
    render(await CourseSlugPage({ params: Promise.resolve({ slug: "fire-safety-basics" }) }));
    expect(screen.getByText(/LKR 1,250/i)).toBeInTheDocument();
  });
});
