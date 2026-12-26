// S-053: AC6, EC8 — updateVideo

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config", () => ({
  serverConfig: { supabaseServiceRoleKey: "srk", videoPlaceholderKey: "placeholders/video.jpg" },
  publicConfig: { supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "anon" },
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceRoleClient: vi.fn(),
}));
vi.mock("@/lib/auth/server", () => ({
  requireStaff: vi.fn(),
}));
vi.mock("@/lib/audit/index", () => ({
  writeAuditRow: vi.fn(),
}));
vi.mock("@/lib/media/validateMediaAsset", () => ({
  validateMediaAsset: vi.fn(),
}));

import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { writeAuditRow } from "@/lib/audit/index";
import { validateMediaAsset } from "@/lib/media/validateMediaAsset";
import { updateVideo } from "@/lib/videos/actions/updateVideo";
import { fakeVideoTable } from "./fakeVideoTable";

const STAFF = { ok: true as const, user: { id: "staff-1", claimedRole: "admin" as const } };
const VIDEO_ID = "00000000-0000-4000-8000-000000000030";
const MEDIA_ID = "00000000-0000-4000-8000-000000000050";
const UPDATED_AT = "2026-01-01T00:00:00Z";

const SAVED_ROW = {
  id: VIDEO_ID,
  youtube_id: "dQw4w9WgXcQ",
  title: "Updated Title",
  description: null,
  category_id: "00000000-0000-4000-8000-000000000020",
  thumbnail_key: "media/custom.jpg",
  thumbnail_source: "custom",
  locale: "en",
  status: "draft",
  published_at: null,
  updated_at: "2026-01-02T00:00:00Z",
  created_at: "2026-01-01T00:00:00Z",
};

function makeSupabase(overrides: { data?: unknown; error?: unknown } = {}) {
  const single = vi.fn().mockResolvedValue({ data: overrides.data ?? SAVED_ROW, error: overrides.error ?? null });
  const select = vi.fn().mockReturnValue({ single });
  const eq: ReturnType<typeof vi.fn> = vi.fn();
  const is = vi.fn().mockReturnValue({ select });
  eq.mockReturnValue({ select, single, eq, is });
  const update = vi.fn().mockReturnValue({ eq });
  return { from: vi.fn().mockReturnValue({ update }) } as unknown as ReturnType<typeof createSupabaseServiceRoleClient>;
}

beforeEach(() => {
  vi.mocked(requireStaff).mockResolvedValue(STAFF as never);
  vi.mocked(writeAuditRow).mockResolvedValue(undefined);
  vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(makeSupabase());
  vi.mocked(validateMediaAsset).mockResolvedValue({ ok: true, key: "media/custom.jpg" });
});

describe("updateVideo — AC6: custom thumbnail replaces copy", () => {
  it("writes the asset key and thumbnail_source = custom", async () => {
    const table = fakeVideoTable({ ...SAVED_ROW, updated_at: UPDATED_AT, deleted_at: null });
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(table.client);
    const result = await updateVideo({ id: VIDEO_ID, customThumbnailMediaId: MEDIA_ID, updatedAt: UPDATED_AT });
    expect(result.ok).toBe(true);
    expect(table.updates).toEqual([{ thumbnail_key: "media/custom.jpg", thumbnail_source: "custom" }]);
  });

  it("validates media asset is confirmed and ready", async () => {
    await updateVideo({ id: VIDEO_ID, customThumbnailMediaId: MEDIA_ID, updatedAt: UPDATED_AT });
    expect(validateMediaAsset).toHaveBeenCalledWith(MEDIA_ID, expect.anything());
  });

  it("writes video.update audit row", async () => {
    await updateVideo({ id: VIDEO_ID, title: "New Title", updatedAt: UPDATED_AT });
    expect(writeAuditRow).toHaveBeenCalledWith(expect.objectContaining({ action: "video.update" }));
  });
});

describe("updateVideo — EC8: pending or non-existent media id", () => {
  it("returns validation_failed when media asset is pending", async () => {
    vi.mocked(validateMediaAsset).mockResolvedValue({ ok: false, code: "not_ready" });
    const result = await updateVideo({ id: VIDEO_ID, customThumbnailMediaId: MEDIA_ID, updatedAt: UPDATED_AT });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("validation_failed");
  });

  it("returns validation_failed when media asset does not exist", async () => {
    vi.mocked(validateMediaAsset).mockResolvedValue({ ok: false, code: "not_found" });
    const result = await updateVideo({ id: VIDEO_ID, customThumbnailMediaId: MEDIA_ID, updatedAt: UPDATED_AT });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("validation_failed");
  });
});

describe("updateVideo — version guard", () => {
  const STALE = "2025-01-01T00:00:00Z";

  async function update(row: Record<string, unknown> | null) {
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(fakeVideoTable(row).client);
    return updateVideo({ id: VIDEO_ID, title: "T", updatedAt: STALE });
  }

  it("returns version_conflict for a stale version of an existing video", async () => {
    expect(await update({ ...SAVED_ROW, deleted_at: null })).toEqual({ ok: false, code: "version_conflict" });
  });

  it("returns not_found for a missing video", async () => {
    expect(await update(null)).toEqual({ ok: false, code: "not_found" });
  });

  it("returns not_found for a deleted video", async () => {
    expect(await update({ ...SAVED_ROW, deleted_at: STALE })).toEqual({ ok: false, code: "not_found" });
  });
});

// ─── L-011 ──────────────────────────────────────────────────────────────────

// Exactly what PostgREST returns for a timestamptz column.
const DB_TIMESTAMP = "2026-12-25T13:13:43.567446+00:00";

describe("updateVideo — L-011 B1: database timestamps", () => {
  it("accepts an offset microsecond updatedAt and matches it unchanged", async () => {
    const table = fakeVideoTable({ ...SAVED_ROW, updated_at: DB_TIMESTAMP, deleted_at: null });
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(table.client);
    const result = await updateVideo({ id: VIDEO_ID, title: "T", updatedAt: DB_TIMESTAMP });
    expect(result.ok).toBe(true);
    expect(table.eqCalls).toContainEqual(["updated_at", DB_TIMESTAMP]);
  });
});

describe("updateVideo — L-011 B5: soft-deleted video", () => {
  it("returns not_found and writes no video.update row", async () => {
    vi.mocked(writeAuditRow).mockClear();
    const table = fakeVideoTable({ ...SAVED_ROW, updated_at: DB_TIMESTAMP, deleted_at: DB_TIMESTAMP });
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(table.client);
    const result = await updateVideo({ id: VIDEO_ID, title: "T", updatedAt: DB_TIMESTAMP });
    expect(result).toEqual({ ok: false, code: "not_found" });
    expect(writeAuditRow).not.toHaveBeenCalled();
  });
});

describe("updateVideo — L-011: nothing to change / unknown category", () => {
  it("returns validation_failed, not a conflict, when there is no change", async () => {
    const table = fakeVideoTable({ ...SAVED_ROW, updated_at: DB_TIMESTAMP, deleted_at: null });
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(table.client);
    const result = await updateVideo({ id: VIDEO_ID, updatedAt: DB_TIMESTAMP });
    expect(result).toEqual({ ok: false, code: "validation_failed", field: "id" });
    expect(table.updates).toEqual([]);
  });

  it("maps a foreign key error to the categoryId field", async () => {
    const single = vi.fn().mockResolvedValue({ data: null, error: { code: "23503" } });
    const chain: Record<string, unknown> = { single };
    for (const m of ["update", "eq", "is", "select"]) chain[m] = () => chain;
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue({ from: () => chain } as never);
    const result = await updateVideo({ id: VIDEO_ID, categoryId: SAVED_ROW.category_id, updatedAt: DB_TIMESTAMP });
    expect(result).toEqual({ ok: false, code: "validation_failed", field: "categoryId" });
  });
});

describe("updateVideo — L-011: audit write failure", () => {
  it("keeps the change and logs the action and id only", async () => {
    vi.mocked(requireStaff).mockResolvedValue(STAFF as never);
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(makeSupabase());
    vi.mocked(writeAuditRow).mockRejectedValue(new Error("db down"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await updateVideo({ id: VIDEO_ID, title: "T", updatedAt: UPDATED_AT });
    expect(result.ok).toBe(true);
    expect(log).toHaveBeenCalledWith(`[video] audit write failed: video.update ${SAVED_ROW.id}`);
    log.mockRestore();
  });
});

describe("updateVideo — L-011: server trims title and description", () => {
  it("refuses a title of only spaces", async () => {
    const result = await updateVideo({ id: VIDEO_ID, title: "   ", updatedAt: UPDATED_AT });
    expect(result).toEqual({ ok: false, code: "validation_failed", field: "title" });
  });

  it("stores trimmed values", async () => {
    const table = fakeVideoTable({ ...SAVED_ROW, updated_at: DB_TIMESTAMP, deleted_at: null });
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(table.client);
    await updateVideo({ id: VIDEO_ID, title: "  T  ", description: "  D  ", updatedAt: DB_TIMESTAMP });
    expect(table.updates[0]).toEqual({ title: "T", description: "D" });
  });
});

describe("updateVideo — L-011: only the requested video", () => {
  const OTHER = {
    ...SAVED_ROW,
    id: "00000000-0000-4000-8000-000000000031",
    youtube_id: "aaaaaaaaaaa",
    title: "Other video",
    updated_at: DB_TIMESTAMP,
    deleted_at: null,
  };

  async function update(rows: Record<string, unknown>[]) {
    const table = fakeVideoTable(rows);
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(table.client);
    const result = await updateVideo({ id: VIDEO_ID, title: "New", updatedAt: DB_TIMESTAMP });
    return { result, table };
  }

  it("changes the requested video and leaves the other one alone", async () => {
    const { result, table } = await update([OTHER, { ...SAVED_ROW, updated_at: DB_TIMESTAMP, deleted_at: null }]);
    expect(result).toMatchObject({ ok: true, video: { id: VIDEO_ID, title: "New" } });
    expect(table.rows.map((r) => r.title)).toEqual(["Other video", "New"]);
  });

  it("never changes another video that has the same version", async () => {
    const { result, table } = await update([OTHER, { ...SAVED_ROW, deleted_at: null }]);
    expect(result).toEqual({ ok: false, code: "version_conflict" });
    expect(table.rows[0]).toEqual(OTHER);
  });

  it("reports a missing video as not_found while others exist", async () => {
    const { result, table } = await update([OTHER]);
    expect(result).toEqual({ ok: false, code: "not_found" });
    expect(table.rows).toEqual([OTHER]);
  });
});
