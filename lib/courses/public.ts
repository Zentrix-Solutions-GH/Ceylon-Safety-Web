// S-109: lib/courses/public.ts — server-only helpers for course listing and detail.
import "server-only";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import type {
  PublicCourse,
  ListPublicCoursesResult,
  GetPublicCourseResult,
} from "@/types/course";

// ---------------------------------------------------------------------------
// listPublicCourses
// ---------------------------------------------------------------------------

export async function listPublicCourses(params?: {
  limit?: number;
  offset?: number;
}): Promise<ListPublicCoursesResult> {
  const limit = Math.min(params?.limit ?? 50, 100);
  const offset = params?.offset ?? 0;

  const supabase = createSupabaseServiceRoleClient();

  const { data, error, count } = await supabase
    .from("courses")
    .select(
      `id, locale, translation_group_id, slug, title, description,
       level, lesson_count, duration_minutes,
       pricing_type, price_cents, thumbnail_key, is_coming_soon,
       created_at, updated_at, deleted_at,
       categories ( name )`,
      { count: "exact" }
    )
    .eq("status", "published")
    .is("deleted_at", null)
    .eq("locale", "en")
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    return { ok: false, code: "unknown", reason: error.message };
  }

  const courses: PublicCourse[] = (data ?? []).map((row: Record<string, unknown>) => ({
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
    deleted_at: (row.deleted_at ?? null) as string | null,
  }));

  return {
    ok: true,
    data: { courses, limit, offset, total: count ?? courses.length },
  };
}

// ---------------------------------------------------------------------------
// getPublicCourse
// ---------------------------------------------------------------------------

export async function getPublicCourse(slug: string): Promise<GetPublicCourseResult> {
  const supabase = createSupabaseServiceRoleClient();

  const { data, error } = await supabase
    .from("courses")
    .select(
      `id, locale, translation_group_id, slug, title, description,
       level, lesson_count, duration_minutes,
       pricing_type, price_cents, thumbnail_key, is_coming_soon,
       created_at, updated_at, deleted_at,
       categories ( name )`
    )
    .eq("status", "published")
    .is("deleted_at", null)
    .eq("locale", "en")
    .eq("slug", slug)
    .maybeSingle();

  if (error) {
    return { ok: false, code: "unknown", reason: error.message };
  }

  if (data) {
    const row = data as Record<string, unknown>;
    const course: PublicCourse = {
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
      deleted_at: (row.deleted_at ?? null) as string | null,
    };
    return { ok: true, data: { course } };
  }

  // Not found — check slug_redirects for a matching old_slug on a course entity.
  // The table stores entity_id (the course's id), not new_slug directly.
  // We fetch entity_id then look up the current slug from the courses table.
  const { data: redirRow, error: redirError } = await supabase
    .from("slug_redirects")
    .select("entity_id")
    .eq("entity_type", "course")
    .eq("old_slug", slug)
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
