// S-109 Backend tests: GET /api/courses and GET /api/courses/[slug]
// Red phase only — no implementation exists yet. All tests must FAIL.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import type { PublicCourse } from "@/types/course";

vi.mock("server-only", () => ({}));

// Mock the lib functions that the routes will call.
// These modules do not exist yet — vi.mock will auto-stub them.
vi.mock("@/lib/courses/public", () => ({
  listPublicCourses: vi.fn(),
  getPublicCourse: vi.fn(),
}));

import { listPublicCourses, getPublicCourse } from "@/lib/courses/public";
// Routes do not exist yet — imports will fail, causing compile-time failures (red).
import { GET as listGET } from "@/app/api/courses/route";
import { GET as detailGET } from "@/app/api/courses/[slug]/route";

const mockList = vi.mocked(listPublicCourses);
const mockGet = vi.mocked(getPublicCourse);

// ---------------------------------------------------------------------------
// Seed data helpers
// ---------------------------------------------------------------------------

const seedCourses: PublicCourse[] = [
  {
    id: "00000000-0000-0000-0000-000000000001",
    locale: "en",
    translation_group_id: "aaaaaaaa-0000-0000-0000-000000000001",
    slug: "fire-safety-basics",
    title: "Fire Safety Basics",
    description: "Learn the fundamentals of fire safety.\n\nSecond paragraph.",
    level: "Beginner",
    lesson_count: 8,
    duration_minutes: 120,
    pricing_type: "paid",
    price_cents: 1250000,
    category_name: "Fire Safety",
    thumbnail_key: "courses/fire-safety-basics.jpg",
    is_coming_soon: true,
    created_at: "2026-10-20T10:00:00.000Z",
    updated_at: "2026-10-20T10:00:00.000Z",
    deleted_at: null,
  },
  {
    id: "00000000-0000-0000-0000-000000000002",
    locale: "en",
    translation_group_id: "aaaaaaaa-0000-0000-0000-000000000002",
    slug: "first-aid-essentials",
    title: "First Aid Essentials",
    description: "Introduction to first aid.",
    level: null,
    lesson_count: null,
    duration_minutes: null,
    pricing_type: "free",
    price_cents: null,
    category_name: "First Aid",
    thumbnail_key: null,
    is_coming_soon: true,
    created_at: "2026-10-19T10:00:00.000Z",
    updated_at: "2026-10-19T10:00:00.000Z",
    deleted_at: null,
  },
  {
    id: "00000000-0000-0000-0000-000000000003",
    locale: "en",
    translation_group_id: "aaaaaaaa-0000-0000-0000-000000000003",
    slug: "hazard-identification",
    title: "Hazard Identification",
    description: "Spot workplace hazards before they cause harm.",
    level: "Advanced",
    lesson_count: 15,
    duration_minutes: 300,
    pricing_type: "enquire",
    price_cents: null,
    category_name: "Workplace Safety",
    thumbnail_key: "courses/hazard-identification.jpg",
    is_coming_soon: true,
    created_at: "2026-10-18T10:00:00.000Z",
    updated_at: "2026-10-18T10:00:00.000Z",
    deleted_at: null,
  },
];

function makeListRequest(params: Record<string, string> = {}) {
  const url = new URL("http://localhost/api/courses");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return new NextRequest(url.toString());
}

function makeDetailRequest(slug: string) {
  return new NextRequest(`http://localhost/api/courses/${slug}`);
}

beforeEach(() => vi.clearAllMocks());

// ---------------------------------------------------------------------------
// GET /api/courses — list
// ---------------------------------------------------------------------------

describe("GET /api/courses — list published courses (AC1)", () => {
  it("returns 200 with published, non-deleted, locale=en courses ordered by created_at DESC", async () => {
    mockList.mockResolvedValue({ ok: true, data: { courses: seedCourses } });

    const res = await listGET(makeListRequest());

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.courses).toHaveLength(3);
    // newest first: fire-safety-basics (2026-10-20) → first-aid-essentials → hazard-identification
    expect(body.courses[0].slug).toBe("fire-safety-basics");
    expect(body.courses[1].slug).toBe("first-aid-essentials");
    expect(body.courses[2].slug).toBe("hazard-identification");
    // status field must NOT appear in response
    expect(body.courses[0]).not.toHaveProperty("status");
  });

  it("respects limit/offset pagination parameters and returns cursor metadata", async () => {
    const page1 = [seedCourses[0], seedCourses[1]];
    mockList.mockResolvedValue({
      ok: true,
      data: { courses: page1, limit: 2, offset: 0, total: 3 },
    });

    const res = await listGET(makeListRequest({ limit: "2", offset: "0" }));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.courses).toHaveLength(2);
    expect(body.limit).toBe(2);
    expect(body.offset).toBe(0);
    expect(body.total).toBe(3);
  });

  it("returns 200 with empty courses array when no published courses exist (AC4)", async () => {
    mockList.mockResolvedValue({ ok: true, data: { courses: [] } });

    const res = await listGET(makeListRequest());

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.courses).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// GET /api/courses/[slug] — detail
// ---------------------------------------------------------------------------

describe("GET /api/courses/[slug] — course detail (AC2)", () => {
  it("returns 200 with single published course including category_name from join", async () => {
    mockGet.mockResolvedValue({ ok: true, data: { course: seedCourses[0] } });

    const res = await detailGET(makeDetailRequest("fire-safety-basics"), {
      params: Promise.resolve({ slug: "fire-safety-basics" }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.course.slug).toBe("fire-safety-basics");
    expect(body.course.category_name).toBe("Fire Safety");
    // status must not leak
    expect(body.course).not.toHaveProperty("status");
  });

  it("returns is_coming_soon field in the course detail response (AC1)", async () => {
    mockGet.mockResolvedValue({ ok: true, data: { course: seedCourses[0] } });

    const res = await detailGET(makeDetailRequest("fire-safety-basics"), {
      params: Promise.resolve({ slug: "fire-safety-basics" }),
    });

    const body = await res.json();
    expect(body.course).toHaveProperty("is_coming_soon");
    expect(body.course.is_coming_soon).toBe(true);
  });

  it("returns pricing_type=paid with price_cents for a paid course (EC2)", async () => {
    mockGet.mockResolvedValue({ ok: true, data: { course: seedCourses[0] } });

    const res = await detailGET(makeDetailRequest("fire-safety-basics"), {
      params: Promise.resolve({ slug: "fire-safety-basics" }),
    });

    const body = await res.json();
    expect(body.course.pricing_type).toBe("paid");
    expect(body.course.price_cents).toBe(1250000);
  });

  it("returns pricing_type=free with price_cents=null for a free course (EC2)", async () => {
    mockGet.mockResolvedValue({ ok: true, data: { course: seedCourses[1] } });

    const res = await detailGET(makeDetailRequest("first-aid-essentials"), {
      params: Promise.resolve({ slug: "first-aid-essentials" }),
    });

    const body = await res.json();
    expect(body.course.pricing_type).toBe("free");
    expect(body.course.price_cents).toBeNull();
  });

  it("returns pricing_type=enquire with price_cents=null for enquire course (EC2)", async () => {
    mockGet.mockResolvedValue({ ok: true, data: { course: seedCourses[2] } });

    const res = await detailGET(makeDetailRequest("hazard-identification"), {
      params: Promise.resolve({ slug: "hazard-identification" }),
    });

    const body = await res.json();
    expect(body.course.pricing_type).toBe("enquire");
    expect(body.course.price_cents).toBeNull();
  });
});

describe("GET /api/courses/[slug] — not found / draft / deleted (AC3)", () => {
  it("returns 404 when course is draft", async () => {
    mockGet.mockResolvedValue({ ok: false, code: "not_found" });

    const res = await detailGET(makeDetailRequest("draft-course"), {
      params: Promise.resolve({ slug: "draft-course" }),
    });

    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.code).toBe("not_found");
  });

  it("returns 404 when course is deleted (soft-deleted)", async () => {
    mockGet.mockResolvedValue({ ok: false, code: "not_found" });

    const res = await detailGET(makeDetailRequest("deleted-course"), {
      params: Promise.resolve({ slug: "deleted-course" }),
    });

    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.ok).toBe(false);
  });

  it("returns 404 when course does not exist at all", async () => {
    mockGet.mockResolvedValue({ ok: false, code: "not_found" });

    const res = await detailGET(makeDetailRequest("no-such-course"), {
      params: Promise.resolve({ slug: "no-such-course" }),
    });

    expect(res.status).toBe(404);
  });
});

describe("GET /api/courses/[slug] — slug redirect (AC3, EC3)", () => {
  it("returns structured redirect object with new slug when old slug exists in slug_redirects", async () => {
    mockGet.mockResolvedValue({
      ok: true,
      data: { redirect: "/courses/fire-safety-basics" },
    });

    const res = await detailGET(makeDetailRequest("old-fire-safety"), {
      params: Promise.resolve({ slug: "old-fire-safety" }),
    });

    // Route must return 200 with { redirect: "/courses/new-slug" } so the
    // Server Component can call redirect() for a 308 response.
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty("redirect");
    expect(body.redirect).toBe("/courses/fire-safety-basics");
    // No course object in a redirect response
    expect(body).not.toHaveProperty("course");
  });
});

describe("GET /api/courses/[slug] — slug validation", () => {
  it("returns 400 validation error when slug exceeds 120 characters", async () => {
    const longSlug = "a".repeat(121);

    const res = await detailGET(makeDetailRequest(longSlug), {
      params: Promise.resolve({ slug: longSlug }),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.code).toBe("validation_failed");
    expect(mockGet).not.toHaveBeenCalled();
  });

  it("returns 400 validation error when slug contains non-alphanumeric/hyphen chars", async () => {
    const badSlug = "fire safety<script>";

    const res = await detailGET(makeDetailRequest(badSlug), {
      params: Promise.resolve({ slug: badSlug }),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.code).toBe("validation_failed");
    expect(mockGet).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Cache-Control header (AC6)
// ---------------------------------------------------------------------------

describe("Cache-Control header on all courses routes (AC6)", () => {
  it("GET /api/courses includes Cache-Control: public, max-age=60, stale-while-revalidate=300", async () => {
    mockList.mockResolvedValue({ ok: true, data: { courses: seedCourses } });

    const res = await listGET(makeListRequest());

    expect(res.headers.get("Cache-Control")).toBe(
      "public, max-age=60, stale-while-revalidate=300"
    );
  });

  it("GET /api/courses/[slug] includes Cache-Control: public, max-age=60, stale-while-revalidate=300", async () => {
    mockGet.mockResolvedValue({ ok: true, data: { course: seedCourses[0] } });

    const res = await detailGET(makeDetailRequest("fire-safety-basics"), {
      params: Promise.resolve({ slug: "fire-safety-basics" }),
    });

    expect(res.headers.get("Cache-Control")).toBe(
      "public, max-age=60, stale-while-revalidate=300"
    );
  });
});
