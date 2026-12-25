import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth/server";
import { listAuditLog } from "@/lib/admin/audit-log";

export const dynamic = "force-dynamic";

// Max lengths to guard against obviously oversized inputs before they reach the query layer.
const MAX_PARAM_LENGTH = 200;

function trimParam(val: string | null): string | undefined {
  if (!val) return undefined;
  // Silently truncate oversized params — invalid filters return 0 rows, not an error.
  return val.length > MAX_PARAM_LENGTH ? val.slice(0, MAX_PARAM_LENGTH) : val;
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  // The route checks independently of the data layer (CLAUDE.md: "the page and the
  // data layer each check independently") — listAuditLog() also calls
  // requireSuperAdmin() internally, so this is defense in depth, not the sole gate.
  const auth = await requireSuperAdmin();
  if (!auth.ok) {
    if (auth.code === "reauth_required" || auth.code === "mfa_required") {
      return NextResponse.json({ error: auth.code }, { status: 401 });
    }
    return NextResponse.json({ error: auth.code }, { status: 403 });
  }

  const { searchParams } = req.nextUrl;

  const result = await listAuditLog({
    cursor: trimParam(searchParams.get("cursor")),
    action: trimParam(searchParams.get("action")),
    actorId: trimParam(searchParams.get("actorId")),
    dateFrom: trimParam(searchParams.get("dateFrom")),
    dateTo: trimParam(searchParams.get("dateTo")),
  });

  if (!result.ok) {
    // reauth_required / mfa_required → 401 (needs re-authentication)
    if (result.code === "reauth_required" || result.code === "mfa_required") {
      return NextResponse.json({ error: result.code }, { status: 401 });
    }
    // not_allowed, unauthenticated → 403
    if (result.code === "not_allowed" || result.code === "unauthenticated") {
      return NextResponse.json({ error: result.code }, { status: 403 });
    }
    // invalid_params → 400 (bad date or cursor supplied by the caller)
    if (result.code === "invalid_params") {
      return NextResponse.json({ error: result.code }, { status: 400 });
    }
    // db_error (and any other unmapped code) → 500
    return NextResponse.json({ error: result.code }, { status: 500 });
  }

  return NextResponse.json({ rows: result.rows, nextCursor: result.nextCursor });
}
