// S-109: GET /api/courses/[slug] — course detail with redirect lookup.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getPublicCourse } from "@/lib/courses/public";

const CACHE_CONTROL = "public, max-age=60, stale-while-revalidate=300";

const slugSchema = z
  .string()
  .max(120, "slug must be 120 characters or fewer")
  .regex(/^[a-zA-Z0-9-]+$/, "slug must contain only alphanumeric characters and hyphens");

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ slug: string }> }
): Promise<NextResponse> {
  const { slug } = await ctx.params;

  const parsed = slugSchema.safeParse(slug);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, code: "validation_failed", reason: parsed.error.issues?.[0]?.message ?? "invalid slug" },
      { status: 400 }
    );
  }

  const result = await getPublicCourse(parsed.data);

  if (!result.ok) {
    if (result.code === "not_found") {
      return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    }
    return NextResponse.json({ ok: false, code: result.code }, { status: 500 });
  }

  if ("redirect" in result.data) {
    return NextResponse.json(
      { ok: true, redirect: result.data.redirect },
      { headers: { "Cache-Control": CACHE_CONTROL } }
    );
  }

  return NextResponse.json(
    { ok: true, course: result.data.course },
    { headers: { "Cache-Control": CACHE_CONTROL } }
  );
}
