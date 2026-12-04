// S-109 Unit tests for lib/courses/public.ts
// Tests the lib functions directly with a mocked Supabase anon client.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

// ---------------------------------------------------------------------------
// Supabase anon client mock
// ---------------------------------------------------------------------------

// We capture the builder chain so each test can configure the terminal result.
type BuilderResult = { data: unknown; error: unknown; count?: number | null };

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const mockTerminal = vi.fn<() => Promise<BuilderResult>>();

const builder = {
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  is: vi.fn().mockReturnThis(),
  order: vi.fn().mockReturnThis(),
  range: vi.fn().mockReturnThis(),
  maybeSingle: vi.fn(),
};

// Make builder methods return the builder itself (chainable), except the
// terminal calls which we override per test.
(["select", "eq", "is", "order", "range"] as const).forEach((m) => {
  builder[m].mockReturnValue(builder);
});

const mockFrom = vi.fn().mockReturnValue(builder);

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseAnonClient: vi.fn(() => ({ from: mockFrom })),
}));

import { listPublicCourses, getPublicCourse } from "@/lib/courses/public";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "00000000-0000-0000-0000-000000000001",
    locale: "en",
    translation_group_id: "aaaaaaaa-0000-0000-0000-000000000001",
    slug: "fire-safety-basics",
    title: "Fire Safety Basics",
    description: "Learn fire safety.",
    level: "Beginner",
    lesson_count: 8,
    duration_minutes: 120,
    pricing_type: "paid",
    price_cents: 1250000,
    is_coming_soon: true,
    created_at: "2026-10-20T10:00:00.000Z",
    updated_at: "2026-10-20T10:00:00.000Z",
    categories: { name: "Fire Safety" },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  // Re-wire chain after clearAllMocks resets return values
  (["select", "eq", "is", "order", "range"] as const).forEach((m) => {
    builder[m].mockReturnValue(builder);
  });
  mockFrom.mockReturnValue(builder);
});

// ---------------------------------------------------------------------------
// listPublicCourses
// ---------------------------------------------------------------------------

describe("listPublicCourses", () => {
  it("filters by status=published, deleted_at=null, locale=en and orders DESC", async () => {
    builder.range.mockResolvedValueOnce({ data: [], error: null, count: 0 });

    await listPublicCourses();

    expect(mockFrom).toHaveBeenCalledWith("courses");
    expect(builder.eq).toHaveBeenCalledWith("status", "published");
    expect(builder.is).toHaveBeenCalledWith("deleted_at", null);
    expect(builder.eq).toHaveBeenCalledWith("locale", "en");
    expect(builder.order).toHaveBeenCalledWith("created_at", { ascending: false });
  });

  it("returns mapped courses ordered by created_at DESC", async () => {
    const rows = [
      makeRow({ slug: "newer", created_at: "2026-10-20T10:00:00.000Z" }),
      makeRow({ slug: "older", created_at: "2026-10-18T10:00:00.000Z" }),
    ];
    builder.range.mockResolvedValueOnce({ data: rows, error: null, count: 2 });

    const result = await listPublicCourses();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.courses).toHaveLength(2);
    expect(result.data.courses[0].slug).toBe("newer");
    expect(result.data.courses[1].slug).toBe("older");
  });

  it("returns empty courses array when no published courses exist", async () => {
    builder.range.mockResolvedValueOnce({ data: [], error: null, count: 0 });

    const result = await listPublicCourses();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.courses).toEqual([]);
    expect(result.data.total).toBe(0);
  });

  it("returns ok:false with code=unknown on DB error", async () => {
    builder.range.mockResolvedValueOnce({ data: null, error: { message: "DB down" }, count: null });

    const result = await listPublicCourses();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("unknown");
  });

  it("clamps limit to max 100", async () => {
    builder.range.mockResolvedValueOnce({ data: [], error: null, count: 0 });

    const result = await listPublicCourses({ limit: 999 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.limit).toBe(100);
  });

  it("clamps limit to min 1", async () => {
    builder.range.mockResolvedValueOnce({ data: [], error: null, count: 0 });

    const result = await listPublicCourses({ limit: 0 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.limit).toBe(1);
  });

  it("defaults limit to 50 when not provided", async () => {
    builder.range.mockResolvedValueOnce({ data: [], error: null, count: 0 });

    const result = await listPublicCourses();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.limit).toBe(50);
  });

  it("omits deleted_at from the mapped response and includes thumbnail_key", async () => {
    const rows = [makeRow({ deleted_at: "2026-10-01T00:00:00.000Z", thumbnail_key: "courses/img.jpg" })];
    builder.range.mockResolvedValueOnce({ data: rows, error: null, count: 1 });

    const result = await listPublicCourses();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.courses[0]).not.toHaveProperty("deleted_at");
    expect(result.data.courses[0].thumbnail_key).toBe("courses/img.jpg");
  });
});

// ---------------------------------------------------------------------------
// getPublicCourse
// ---------------------------------------------------------------------------

describe("getPublicCourse — happy path", () => {
  it("returns the course with category_name joined for a valid published slug", async () => {
    builder.maybeSingle.mockResolvedValueOnce({ data: makeRow(), error: null });

    const result = await getPublicCourse("fire-safety-basics");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    if ("redirect" in result.data) return;
    expect(result.data.course.slug).toBe("fire-safety-basics");
    expect(result.data.course.category_name).toBe("Fire Safety");
  });

  it("omits deleted_at from the course response and includes thumbnail_key", async () => {
    builder.maybeSingle.mockResolvedValueOnce({
      data: makeRow({ deleted_at: "2026-10-01T00:00:00.000Z", thumbnail_key: "courses/img.jpg" }),
      error: null,
    });

    const result = await getPublicCourse("fire-safety-basics");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    if ("redirect" in result.data) return;
    expect(result.data.course).not.toHaveProperty("deleted_at");
    expect(result.data.course.thumbnail_key).toBe("courses/img.jpg");
  });
});

describe("getPublicCourse — not found / draft / deleted", () => {
  it("returns not_found when course query returns null (draft/deleted/non-existent)", async () => {
    // First maybeSingle: course lookup → null
    // Second maybeSingle: slug_redirects lookup → null
    builder.maybeSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: null, error: null });

    const result = await getPublicCourse("non-existent");

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("not_found");
  });

  it("returns ok:false with code=unknown on course DB error", async () => {
    builder.maybeSingle.mockResolvedValueOnce({ data: null, error: { message: "DB error" } });

    const result = await getPublicCourse("fire-safety-basics");

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("unknown");
  });
});

describe("getPublicCourse — redirect lookup", () => {
  it("returns { redirect: '/courses/new-slug' } when old slug exists in slug_redirects", async () => {
    // First maybeSingle: course lookup → null (old slug not found as current slug)
    // Second maybeSingle: slug_redirects → entity_id found
    // Third maybeSingle: courses lookup by entity_id → new slug
    builder.maybeSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { entity_id: "00000000-0000-0000-0000-000000000001" }, error: null })
      .mockResolvedValueOnce({ data: { slug: "fire-safety-basics" }, error: null });

    const result = await getPublicCourse("old-fire-safety");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect("redirect" in result.data).toBe(true);
    if (!("redirect" in result.data)) return;
    expect(result.data.redirect).toBe("/courses/fire-safety-basics");
  });

  it("returns not_found when slug_redirects entry exists but target course is deleted/unpublished", async () => {
    builder.maybeSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { entity_id: "00000000-0000-0000-0000-000000000001" }, error: null })
      .mockResolvedValueOnce({ data: null, error: null }); // target no longer published

    const result = await getPublicCourse("old-fire-safety");

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("not_found");
  });

  it("checks slug_redirects with entity_type=course", async () => {
    builder.maybeSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: null, error: null });

    await getPublicCourse("old-slug");

    expect(builder.eq).toHaveBeenCalledWith("entity_type", "course");
    expect(builder.eq).toHaveBeenCalledWith("old_slug", "old-slug");
  });
});

describe("getPublicCourse — slug validation", () => {
  it("returns validation_failed for slug longer than 120 characters", async () => {
    const result = await getPublicCourse("a".repeat(121));

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("validation_failed");
    // DB must not be called
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("returns validation_failed for slug with non-alphanumeric/hyphen characters", async () => {
    const result = await getPublicCourse("bad slug<>");

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("validation_failed");
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("accepts a valid slug with only alphanumeric characters and hyphens", async () => {
    builder.maybeSingle.mockResolvedValueOnce({ data: makeRow(), error: null });

    const result = await getPublicCourse("valid-slug-123");

    expect(result.ok).toBe(true);
  });
});
