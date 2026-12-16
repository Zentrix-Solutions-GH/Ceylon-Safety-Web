// S-109: GET /api/courses — list published courses.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { listPublicCourses } from "@/lib/courses/public";

const CACHE_CONTROL = "public, max-age=60, stale-while-revalidate=300";

const querySchema = z.object({
  limit: z
    .string()
    .optional()
    .transform((v) => (v !== undefined ? parseInt(v, 10) : undefined))
    .pipe(z.number().int().min(1).max(100).optional()),
  offset: z
    .string()
    .optional()
    .transform((v) => (v !== undefined ? parseInt(v, 10) : undefined))
    .pipe(z.number().int().min(0).optional()),
});

export async function GET(req: NextRequest): Promise<NextResponse> {
  const { searchParams } = req.nextUrl;

  const parsed = querySchema.safeParse(Object.fromEntries(searchParams));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, code: "validation_failed", reason: parsed.error.issues?.[0]?.message ?? "invalid input" },
      { status: 400 }
    );
  }

  const result = await listPublicCourses(parsed.data);

  if (!result.ok) {
    return NextResponse.json({ ok: false, code: result.code }, { status: 500 });
  }

  return NextResponse.json(
    { ok: true, ...result.data },
    { headers: { "Cache-Control": CACHE_CONTROL } }
  );
}
