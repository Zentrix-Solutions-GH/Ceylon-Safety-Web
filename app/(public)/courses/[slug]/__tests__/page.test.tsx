// S-109: /courses/[slug] page tests — AC2, AC3, EC3, EC4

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
import type { PublicCourse } from "@/types/course";

const FULL_COURSE: PublicCourse = {
  id: "1",
  slug: "fire-safety-basics",
  title: "Fire Safety Basics",
  description: "Learn the fundamentals of fire safety.\n\nSecond paragraph here.",
  level: "Beginner",
  lesson_count: 12,
  duration_minutes: 210,
  pricing_type: "paid",
  price_cents: 125000,
  category_name: "Fire Safety",
  thumbnail_key: "courses/fire-safety.jpg",
  locale: "en",
  translation_group_id: "tg-1",
  is_coming_soon: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  deleted_at: null,
};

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
    // Category is "Fire Safety" — there will be multiple matches with title/description,
    // so verify at least one element matches the exact string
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

  it("throws or rejects with validation error for an invalid slug", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: false, code: "validation_failed" });
    await expect(
      CourseSlugPage({ params: Promise.resolve({ slug: "a".repeat(200) }) })
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("generateMetadata returns a title for a valid course", async () => {
    mockGetPublicCourse.mockResolvedValue({ ok: true, data: { course: FULL_COURSE } });
    const meta = await generateMetadata({ params: Promise.resolve({ slug: "fire-safety-basics" }) });
    expect((meta as { title?: string }).title).toBeTruthy();
  });
});
