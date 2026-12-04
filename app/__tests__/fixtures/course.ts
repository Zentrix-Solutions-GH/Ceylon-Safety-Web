// Shared test fixture factory for PublicCourse — used across S-109 tests

import type { PublicCourse } from "@/types/course";

export function makeCourse(overrides: Partial<PublicCourse> = {}): PublicCourse {
  return {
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
    ...overrides,
  };
}
