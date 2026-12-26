// L-008: setDocumentStatus is callable from the browser, so its arguments are checked at runtime.
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({
  requireStaff: vi.fn(),
  writeDenied: vi.fn(),
  writeAuditRow: vi.fn(),
  from: vi.fn(),
}));
vi.mock("@/lib/auth/server", () => ({ requireStaff: m.requireStaff }));
vi.mock("@/lib/audit/index", () => ({ writeDenied: m.writeDenied, writeAuditRow: m.writeAuditRow }));
vi.mock("@/lib/ratelimit/index", () => ({ checkAdminWriteLimit: vi.fn().mockResolvedValue({ ok: true }) }));
vi.mock("@/lib/cache/purge", () => ({ purgeDocument: vi.fn().mockResolvedValue({ ok: true }) }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceRoleClient: () => ({ from: m.from }) }));

import { setDocumentStatus } from "@/lib/documents/publish";
import { checkAdminWriteLimit } from "@/lib/ratelimit/index";

const DOC_ID = "aaaa0001-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const UPDATED_AT = "2026-11-01T10:00:00.123456+00:00";
const single = vi.fn();
const update = vi.fn();
const call = (...args: unknown[]) =>
  (setDocumentStatus as unknown as (...a: unknown[]) => Promise<unknown>)(...args);

describe("setDocumentStatus input checks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.requireStaff.mockResolvedValue({ ok: true, user: { id: "staff-1" } });
    m.writeDenied.mockResolvedValue(undefined);
    single.mockResolvedValue({
      data: { id: DOC_ID, status: "published", updated_at: UPDATED_AT, price_cents: 1500, category_id: "c1" },
      error: null,
    });
    m.from.mockReturnValue({ select: () => ({ eq: () => ({ is: () => ({ single }) }) }), update });
  });

  it.each([
    ["an invalid date", [DOC_ID, "publish", "garbage"]],
    ["a missing date", [DOC_ID, "publish", undefined]],
    ["an unknown action", [DOC_ID, "destroy", UPDATED_AT]],
    ["a non-UUID id", ["1", "hide", UPDATED_AT]],
    ["an object as id", [{ id: DOC_ID }, "hide", UPDATED_AT]],
  ])("rejects %s without reading or writing", async (_name, args) => {
    await expect(call(...args)).resolves.toEqual({ ok: false, code: "unknown", reason: "invalid_input" });
    expect(m.from).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("denies before validating, and does not log caller-supplied action text", async () => {
    m.requireStaff.mockResolvedValue({ ok: false, code: "not_allowed" });
    await expect(call(DOC_ID, "x".repeat(5000), "garbage")).resolves.toEqual({ ok: false, code: "not_allowed" });
    expect(m.writeDenied).toHaveBeenCalledWith("unknown", "documents", "set_status");
  });

  it("still logs the real action when a valid call is denied", async () => {
    m.requireStaff.mockResolvedValue({ ok: false, code: "not_allowed" });
    await call(DOC_ID, "hide", UPDATED_AT);
    expect(m.writeDenied).toHaveBeenCalledWith("unknown", "documents", "hide");
  });

  it("accepts a seeded document ID", async () => {
    single.mockResolvedValue({ data: null, error: { code: "PGRST116" } });
    await expect(call("02000050-0000-0000-0000-000000000001", "hide", UPDATED_AT)).resolves.toEqual({
      ok: false, code: "not_found",
    });
    expect(m.from).toHaveBeenCalledWith("documents");
  });

  it("accepts the raw Postgres timestamp form", async () => {
    single.mockResolvedValue({ data: null, error: { code: "PGRST116" } });
    await expect(call(DOC_ID, "hide", UPDATED_AT)).resolves.toEqual({ ok: false, code: "not_found" });
    expect(m.from).toHaveBeenCalledWith("documents");
  });

  it("asks for documents.*", async () => {
    await call(DOC_ID, "hide", "garbage");
    expect(m.requireStaff).toHaveBeenCalledWith("documents.*");
  });

  it("says rate_limited when the write limit is reached, without reading", async () => {
    vi.mocked(checkAdminWriteLimit).mockResolvedValueOnce({ ok: false, reason: "rate_limited" });
    await expect(call(DOC_ID, "publish", UPDATED_AT)).resolves.toEqual({ ok: false, code: "rate_limited" });
    expect(m.from).not.toHaveBeenCalled();
  });
});
