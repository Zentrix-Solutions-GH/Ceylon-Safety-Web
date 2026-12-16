// S-109: lib/courses/public.ts — server-only helpers for public course reads.
// Uses the anon client so RLS governs access (courses are publicly readable).
import "server-only";
import { z } from "zod";
import { createSupabaseAnonClient } from "@/lib/supabase/server";
import type {
  PublicCourse,
  ListPublicCoursesResult,
  GetPublicCourseResult,
} from "@/types/course";

// ---------------------------------------------------------------------------
// Slug validation — shared between lib (direct page calls) and the API route
// ---------------------------------------------------------------------------

export const slugSchema = z
  .string()
  .max(120, "slug must be 120 characters or fewer")
  .regex(/^[a-zA-Z0-9-]+$/, "slug must contain only alphanumeric characters and hyphens");

// ---------------------------------------------------------------------------
// Row-to-PublicCourse mapper
// ---------------------------------------------------------------------------

function mapRow(row: Record<string, unknown>): PublicCourse {
  return {
    id: row.id as string,
    locale: row.locale as string,
    translation_group_id: row.translation_group_id as string,
    slug: row.slug as string,
    title: row.title as string,
    description: row.description as string,
    level: (row.level ?? null) as PublicCourse["level"],
    lesson_count: (row.lesson_count ?? null) as number | null,
    duration_minutes: (row.duration_minutes ?? null) as number | null,
    pricing_type: row.pricing_type as PublicCourse["pricing_type"],
    price_cents: (row.price_cents ?? null) as number | null,
    category_name: row.categories
      ? ((row.categories as Record<string, unknown>).name as string)
      : null,
    thumbnail_key: (row.thumbnail_key ?? null) as string | null,
    is_coming_soon: row.is_coming_soon as boolean,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
  };
}

const COURSE_SELECT = `
  id, locale, translation_group_id, slug, title, description,
  level, lesson_count, duration_minutes,
  pricing_type, price_cents, thumbnail_key, is_coming_soon,
  created_at, updated_at,
  categories ( name )
`;

// ---------------------------------------------------------------------------
// listPublicCourses
// ---------------------------------------------------------------------------

export async function listPublicCourses(params?: {
  limit?: number;
  offset?: number;
}): Promise<ListPublicCoursesResult> {
  const limit = Math.max(1, Math.min(params?.limit ?? 50, 100));
  const offset = Math.max(0, params?.offset ?? 0);

  const supabase = createSupabaseAnonClient();

  const { data, error, count } = await supabase
    .from("courses")
    .select(COURSE_SELECT, { count: "exact" })
    .eq("status", "published")
    .is("deleted_at", null)
    .eq("locale", "en")
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    return { ok: false, code: "unknown", reason: error.message };
  }

  const courses: PublicCourse[] = (data ?? []).map((row) =>
    mapRow(row as Record<string, unknown>)
  );

  return {
    ok: true,
    data: { courses, limit, offset, total: count ?? courses.length },
  };
}

// ---------------------------------------------------------------------------
// getPublicCourse
// ---------------------------------------------------------------------------

export async function getPublicCourse(slug: string): Promise<GetPublicCourseResult> {
  // Validate slug at lib level so app/(public) page calls are also protected.
  const parsed = slugSchema.safeParse(slug);
  if (!parsed.success) {
    return {
      ok: false,
      code: "validation_failed",
      reason: parsed.error.issues?.[0]?.message ?? "invalid slug",
    };
  }

  const supabase = createSupabaseAnonClient();

  const { data, error } = await supabase
    .from("courses")
    .select(COURSE_SELECT)
    .eq("status", "published")
    .is("deleted_at", null)
    .eq("locale", "en")
    .eq("slug", parsed.data)
    .maybeSingle();

  if (error) {
    return { ok: false, code: "unknown", reason: error.message };
  }

  if (data) {
    return { ok: true, data: { course: mapRow(data as Record<string, unknown>) } };
  }

  // Not found — check slug_redirects for a matching old_slug on a course entity.
  // The table stores entity_id (the course's id), not new_slug directly.
  const { data: redirRow, error: redirError } = await supabase
    .from("slug_redirects")
    .select("entity_id")
    .eq("entity_type", "course")
    .eq("old_slug", parsed.data)
    .maybeSingle();

  if (redirError) {
    return { ok: false, code: "unknown", reason: redirError.message };
  }

  if (redirRow) {
    const entityId = (redirRow as Record<string, unknown>).entity_id as string;
    const { data: target, error: targetError } = await supabase
      .from("courses")
      .select("slug")
      .eq("id", entityId)
      .eq("status", "published")
      .is("deleted_at", null)
      .maybeSingle();

    if (targetError) {
      return { ok: false, code: "unknown", reason: targetError.message };
    }

    if (target) {
      const newSlug = (target as Record<string, unknown>).slug as string;
      return { ok: true, data: { redirect: `/courses/${newSlug}` } };
    }
  }

  return { ok: false, code: "not_found" };
}
