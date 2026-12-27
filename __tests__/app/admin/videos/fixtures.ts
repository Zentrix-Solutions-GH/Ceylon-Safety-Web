// L-011: shared fixtures for the admin videos screen tests.

export const CAT_ID = "11111111-1111-4111-8111-111111111111";
export const CATEGORIES = [{ id: CAT_ID, name: "Fire Safety", slug: "fire-safety" }];

/** A real PostgREST timestamp: microseconds and a +00:00 offset. */
export const UPDATED_AT = "2026-12-01T10:00:00.123456+00:00";

export function makeVideo(overrides: Record<string, unknown> = {}) {
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    youtubeId: "dQw4w9WgXcQ",
    title: "Using a fire extinguisher",
    description: "How to use one.",
    categoryId: CAT_ID,
    categoryName: "Fire Safety",
    thumbnailKey: "videos/thumb-480.webp",
    thumbnailSource: "youtube_copy",
    locale: "en",
    status: "draft",
    computedStatus: "draft",
    publishedAt: null as string | null,
    updatedAt: UPDATED_AT,
    createdAt: "2026-11-30T09:00:00+00:00",
    ...overrides,
  };
}

export const STAFF_ROLES = ["super_admin", "admin", "editor"] as const;

export function staffOk(role: string = "admin") {
  return { ok: true, user: { id: "staff-1", claimedRole: role } };
}
