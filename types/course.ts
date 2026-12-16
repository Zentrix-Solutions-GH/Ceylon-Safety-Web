// S-109: Course types — backend defines, frontend consumes.

export type CourseStatus = "draft" | "published" | "hidden";
export type CourseLevel = "Beginner" | "Intermediate" | "Advanced";
export type CoursePricingType = "free" | "paid" | "enquire";

/** Internal server-only row; includes moderation state. Never send to client. */
export type CourseRow = {
  id: string;
  locale: string;
  translation_group_id: string;
  slug: string;
  title: string;
  description: string;
  level: CourseLevel | null;
  lesson_count: number | null;
  duration_minutes: number | null;
  pricing_type: CoursePricingType;
  price_cents: number | null;
  category_id: string | null;
  thumbnail_key: string | null;
  is_coming_soon: boolean;
  status: CourseStatus;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

/**
 * Public API response shape.
 * Intentionally omits: status (moderation), deleted_at (internal metadata).
 * Includes thumbnail_key so the frontend can build a CDN URL via mediaCdnUrl.
 */
export type PublicCourse = {
  id: string;
  locale: string;
  translation_group_id: string;
  slug: string;
  title: string;
  description: string;
  level: CourseLevel | null;
  lesson_count: number | null;
  duration_minutes: number | null;
  pricing_type: CoursePricingType;
  price_cents: number | null;
  category_name: string | null;
  thumbnail_key: string | null;
  is_coming_soon: boolean;
  created_at: string;
  updated_at: string;
};

export type ListPublicCoursesResult =
  | { ok: true; data: { courses: PublicCourse[]; limit?: number; offset?: number; total?: number } }
  | { ok: false; code: string; reason?: string };

export type GetPublicCourseResult =
  | { ok: true; data: { course: PublicCourse } }
  | { ok: true; data: { redirect: string } }
  | { ok: false; code: "not_found" | "validation_failed" | "unknown"; reason?: string };
