// S-109: CourseCard component tests — AC1, AC2, EC1, EC2

import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href }, children),
}));

vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) =>
    React.createElement("img", { src, alt }),
}));

vi.mock("@/lib/config.public", () => ({
  publicConfig: {
    mediaCdnUrl: "https://cdn.test",
  },
}));

import CourseCard from "@/components/courses/CourseCard";
import type { PublicCourse } from "@/types/course";

const BASE_COURSE: PublicCourse = {
  id: "1",
  slug: "fire-safety-basics",
  title: "Fire Safety Basics",
  description: "Learn the fundamentals of fire safety.",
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

describe("CourseCard", () => {
  it("renders thumbnail with course title as alt text", () => {
    render(<CourseCard course={BASE_COURSE} />);
    expect(screen.getByAltText("Fire Safety Basics")).toBeInTheDocument();
  });

  it("renders the course title", () => {
    render(<CourseCard course={BASE_COURSE} />);
    expect(screen.getByText("Fire Safety Basics")).toBeInTheDocument();
  });

  it("renders level when set", () => {
    render(<CourseCard course={BASE_COURSE} />);
    expect(screen.getByText(/Beginner/i)).toBeInTheDocument();
  });

  it("renders lesson count when set and non-zero", () => {
    render(<CourseCard course={BASE_COURSE} />);
    expect(screen.getByText(/12 lessons/i)).toBeInTheDocument();
  });

  it("renders duration when set", () => {
    render(<CourseCard course={BASE_COURSE} />);
    // 210 minutes = 3 hours 30 min
    expect(screen.getByText(/3 hours 30 min/)).toBeInTheDocument();
  });

  it("renders LKR price when pricing_type is 'paid'", () => {
    render(<CourseCard course={BASE_COURSE} />);
    expect(screen.getByText(/LKR 1,250/i)).toBeInTheDocument();
  });

  it("renders 'Free' label when pricing_type is 'free'", () => {
    render(<CourseCard course={{ ...BASE_COURSE, pricing_type: "free", price_cents: null }} />);
    expect(screen.getByText(/Free/i)).toBeInTheDocument();
  });

  it("renders 'Price on request' label when pricing_type is 'enquire'", () => {
    render(<CourseCard course={{ ...BASE_COURSE, pricing_type: "enquire", price_cents: null }} />);
    expect(screen.getByText(/Price on request/i)).toBeInTheDocument();
  });

  it("always renders 'Coming soon' label regardless of pricing_type", () => {
    render(<CourseCard course={BASE_COURSE} />);
    expect(screen.getByText(/Coming soon/i)).toBeInTheDocument();
  });

  it("also renders 'Coming soon' for free courses", () => {
    render(<CourseCard course={{ ...BASE_COURSE, pricing_type: "free", price_cents: null }} />);
    expect(screen.getByText(/Coming soon/i)).toBeInTheDocument();
  });

  it("omits level when null", () => {
    render(<CourseCard course={{ ...BASE_COURSE, level: null }} />);
    expect(screen.queryByText(/Beginner|Intermediate|Advanced/i)).not.toBeInTheDocument();
  });

  it("omits lesson count when null", () => {
    render(<CourseCard course={{ ...BASE_COURSE, lesson_count: null }} />);
    expect(screen.queryByText(/lessons/i)).not.toBeInTheDocument();
  });

  it("omits lesson count when zero (never shows '0 lessons')", () => {
    render(<CourseCard course={{ ...BASE_COURSE, lesson_count: 0 }} />);
    expect(screen.queryByText(/0 lessons/i)).not.toBeInTheDocument();
  });

  it("omits duration when null", () => {
    render(<CourseCard course={{ ...BASE_COURSE, duration_minutes: null }} />);
    // Regex requires a digit before hours/min to avoid matching "Coming soon"
    expect(screen.queryByText(/\d+\s*(hours|min)/i)).not.toBeInTheDocument();
  });

  it("renders link to /courses/[slug]", () => {
    render(<CourseCard course={BASE_COURSE} />);
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "/courses/fire-safety-basics");
  });

  it("EC1: card with only title, price and label renders without errors", () => {
    render(
      <CourseCard
        course={{
          ...BASE_COURSE,
          thumbnail_key: null,
          level: null,
          lesson_count: null,
          duration_minutes: null,
        }}
      />
    );
    expect(screen.getByText("Fire Safety Basics")).toBeInTheDocument();
    expect(screen.getByText(/Coming soon/i)).toBeInTheDocument();
  });
});
