// L-017: Route handler tests for GET /api/admin/audit-log

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

vi.mock("@/lib/admin/audit-log", () => ({
  listAuditLog: vi.fn(),
}));

const mockRequireSuperAdmin = vi.fn();
vi.mock("@/lib/auth/server", () => ({
  requireSuperAdmin: (...args: unknown[]) => mockRequireSuperAdmin(...args),
}));

import { listAuditLog } from "@/lib/admin/audit-log";
import { GET } from "@/app/api/admin/audit-log/route";

const mockListAuditLog = vi.mocked(listAuditLog);

function makeRequest(params: Record<string, string> = {}): NextRequest {
  const url = new URL("http://localhost/api/admin/audit-log");
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  return new NextRequest(url.toString());
}

beforeEach(() => {
  vi.clearAllMocks();
  // Default: route-level auth check passes so existing tests exercise listAuditLog's
  // own result mapping. Auth-denial behavior is tested separately below.
  mockRequireSuperAdmin.mockResolvedValue({ ok: true, user: { id: "u-1" } });
});

describe("GET /api/admin/audit-log — route-level auth check", () => {
  it("returns 401 and never calls listAuditLog when requireSuperAdmin returns reauth_required", async () => {
    mockRequireSuperAdmin.mockResolvedValue({ ok: false, code: "reauth_required" });
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
    expect(mockListAuditLog).not.toHaveBeenCalled();
  });

  it("returns 403 and never calls listAuditLog when requireSuperAdmin returns not_allowed", async () => {
    mockRequireSuperAdmin.mockResolvedValue({ ok: false, code: "not_allowed" });
    const res = await GET(makeRequest());
    expect(res.status).toBe(403);
    expect(mockListAuditLog).not.toHaveBeenCalled();
  });
});

describe("GET /api/admin/audit-log — status codes", () => {
  it("returns 401 for reauth_required", async () => {
    mockListAuditLog.mockResolvedValue({ ok: false, code: "reauth_required" });
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("reauth_required");
  });

  it("returns 401 for mfa_required", async () => {
    mockListAuditLog.mockResolvedValue({ ok: false, code: "mfa_required" });
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("mfa_required");
  });

  it("returns 403 for not_allowed", async () => {
    mockListAuditLog.mockResolvedValue({ ok: false, code: "not_allowed" });
    const res = await GET(makeRequest());
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("not_allowed");
  });

  it("returns 403 for unauthenticated", async () => {
    mockListAuditLog.mockResolvedValue({ ok: false, code: "unauthenticated" });
    const res = await GET(makeRequest());
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("unauthenticated");
  });

  it("returns 400 for invalid_params", async () => {
    mockListAuditLog.mockResolvedValue({ ok: false, code: "invalid_params" });
    const res = await GET(makeRequest({ dateFrom: "not-a-date" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("invalid_params");
  });

  it("returns 500 for db_error", async () => {
    mockListAuditLog.mockResolvedValue({ ok: false, code: "db_error" });
    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("db_error");
  });

  it("returns 200 with rows and nextCursor on success", async () => {
    mockListAuditLog.mockResolvedValue({
      ok: true,
      rows: [
        {
          id: 1,
          actorId: "actor-1",
          actorName: "Alice",
          action: "settings.change",
          entityType: "settings",
          entityId: "s-1",
          before: null,
          after: null,
          createdAt: "2026-12-24T00:00:00.000Z",
        },
      ],
      nextCursor: "abc123",
    });
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.rows).toHaveLength(1);
    expect(body.nextCursor).toBe("abc123");
  });
});

describe("GET /api/admin/audit-log — trimParam behaviour", () => {
  it("truncates oversized query params to 200 chars without crashing", async () => {
    mockListAuditLog.mockResolvedValue({ ok: true, rows: [], nextCursor: null });
    const oversized = "x".repeat(500);
    const res = await GET(makeRequest({ action: oversized, cursor: oversized }));
    expect(res.status).toBe(200);
    // Verify listAuditLog was called with truncated values, not the full 500-char string
    expect(mockListAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "x".repeat(200),
        cursor: "x".repeat(200),
      })
    );
  });

  it("passes undefined for absent params", async () => {
    mockListAuditLog.mockResolvedValue({ ok: true, rows: [], nextCursor: null });
    await GET(makeRequest());
    expect(mockListAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        cursor: undefined,
        action: undefined,
        actorId: undefined,
        dateFrom: undefined,
        dateTo: undefined,
      })
    );
  });
});
