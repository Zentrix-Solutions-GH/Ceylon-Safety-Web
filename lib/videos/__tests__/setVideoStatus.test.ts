// S-053: AC7, EC9 — setVideoStatus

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
vi.mock("@/lib/cache/purge", () => ({
  purgeVideo: vi.fn(),
}));

import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth/server";
import { writeAuditRow } from "@/lib/audit/index";
import { purgeVideo } from "@/lib/cache/purge";
import { setVideoStatus } from "@/lib/videos/actions/setVideoStatus";
import { fakeVideoTable } from "./fakeVideoTable";

const STAFF = { ok: true as const, user: { id: "staff-1", claimedRole: "admin" as const } };
const VIDEO_ID = "00000000-0000-4000-8000-000000000030";
const UPDATED_AT = "2026-01-01T00:00:00Z";
const CAT_ID = "00000000-0000-4000-8000-000000000020";

function makeRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: VIDEO_ID,
    youtube_id: "dQw4w9WgXcQ",
    title: "Test Video",
    description: null,
    category_id: CAT_ID,
    thumbnail_key: "thumbnails/test.jpg",
    thumbnail_source: "youtube_copy",
    locale: "en",
    status: "draft",
    published_at: null,
    updated_at: "2026-01-02T00:00:00Z",
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeSupabase(row: Record<string, unknown> | null = makeRow(), dbError: unknown = null) {
  const single = vi.fn().mockResolvedValue({ data: row, error: dbError });
  const select = vi.fn().mockReturnValue({ single });
  // is() is called after the second eq() for non-delete actions (deleted_at IS NULL guard)
  const is: ReturnType<typeof vi.fn> = vi.fn().mockReturnValue({ select, single });
  const eq: ReturnType<typeof vi.fn> = vi.fn();
  eq.mockReturnValue({ select, single, eq, is });
  const update = vi.fn().mockReturnValue({ eq });
  return { from: vi.fn().mockReturnValue({ update }) } as unknown as ReturnType<typeof createSupabaseServiceRoleClient>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireStaff).mockResolvedValue(STAFF as never);
  vi.mocked(writeAuditRow).mockResolvedValue(undefined);
  vi.mocked(purgeVideo).mockResolvedValue({ ok: true });
  vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(makeSupabase());
});

describe("setVideoStatus — AC7: audit events", () => {
  it("writes video.publish on publish action", async () => {
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(
      makeSupabase(makeRow({ status: "published", published_at: "2026-01-01T00:00:00Z" }))
    );
    await setVideoStatus({ id: VIDEO_ID, action: "publish", publishedAt: "2026-01-01T00:00:00Z", updatedAt: UPDATED_AT });
    expect(writeAuditRow).toHaveBeenCalledWith(expect.objectContaining({ action: "video.publish" }));
  });

  it("writes video.hide on hide action", async () => {
    await setVideoStatus({ id: VIDEO_ID, action: "hide", updatedAt: UPDATED_AT });
    expect(writeAuditRow).toHaveBeenCalledWith(expect.objectContaining({ action: "video.hide" }));
  });

  it("writes video.unhide on unhide action", async () => {
    await setVideoStatus({ id: VIDEO_ID, action: "unhide", updatedAt: UPDATED_AT });
    expect(writeAuditRow).toHaveBeenCalledWith(expect.objectContaining({ action: "video.unhide" }));
  });

  it("writes video.delete on delete action", async () => {
    await setVideoStatus({ id: VIDEO_ID, action: "delete", updatedAt: UPDATED_AT });
    expect(writeAuditRow).toHaveBeenCalledWith(expect.objectContaining({ action: "video.delete" }));
  });
});

describe("setVideoStatus — AC7: publish validation", () => {
  it("returns validation_failed when published_at missing on publish", async () => {
    const result = await setVideoStatus({ id: VIDEO_ID, action: "publish", updatedAt: UPDATED_AT });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("validation_failed");
  });
});

describe("setVideoStatus — AC8: purge on hide and delete", () => {
  it("calls purgeVideo on hide", async () => {
    await setVideoStatus({ id: VIDEO_ID, action: "hide", updatedAt: UPDATED_AT });
    expect(purgeVideo).toHaveBeenCalledWith(VIDEO_ID, expect.anything());
  });

  it("calls purgeVideo on delete", async () => {
    await setVideoStatus({ id: VIDEO_ID, action: "delete", updatedAt: UPDATED_AT });
    expect(purgeVideo).toHaveBeenCalledWith(VIDEO_ID, expect.anything());
  });

  it("does NOT call purgeVideo on publish (60s cache window handles it)", async () => {
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(
      makeSupabase(makeRow({ status: "published", published_at: "2026-01-01T00:00:00Z" }))
    );
    await setVideoStatus({ id: VIDEO_ID, action: "publish", publishedAt: "2026-01-01T00:00:00Z", updatedAt: UPDATED_AT });
    expect(purgeVideo).not.toHaveBeenCalled();
  });

  it("returns purge_failed when purge fails but change stays saved", async () => {
    vi.mocked(purgeVideo).mockResolvedValue({ ok: false, code: "purge_failed" });
    const result = await setVideoStatus({ id: VIDEO_ID, action: "hide", updatedAt: UPDATED_AT });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("purge_failed");
  });
});

describe("setVideoStatus — EC9: placeholder thumbnail at publish", () => {
  it("allows publish when thumbnail is the placeholder (placeholder counts as valid)", async () => {
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(
      makeSupabase(makeRow({ status: "published", published_at: "2026-01-01T00:00:00Z", thumbnail_key: "placeholders/video.jpg", title: "T", category_id: CAT_ID }))
    );
    const result = await setVideoStatus({ id: VIDEO_ID, action: "publish", publishedAt: "2026-01-01T00:00:00Z", updatedAt: UPDATED_AT });
    expect(result.ok).toBe(true);
  });
});

// ─── L-011 ──────────────────────────────────────────────────────────────────

// Exactly what PostgREST returns for a timestamptz column.
const DB_TIMESTAMP = "2026-12-25T13:13:43.567446+00:00";

type Action = "publish" | "hide" | "unhide" | "delete";

function setup(status: string, deletedAt: string | null = null) {
  const table = fakeVideoTable(makeRow({ status, updated_at: DB_TIMESTAMP, deleted_at: deletedAt }));
  vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(table.client);
  return table;
}

const run = (action: Action) =>
  setVideoStatus({
    id: VIDEO_ID,
    action,
    updatedAt: DB_TIMESTAMP,
    ...(action === "publish" ? { publishedAt: DB_TIMESTAMP } : {}),
  });

describe("setVideoStatus — L-011 B1: database timestamps", () => {
  it("accepts offset microsecond timestamps and matches updatedAt unchanged", async () => {
    const table = setup("draft");
    const result = await run("publish");
    expect(result.ok).toBe(true);
    expect(table.eqCalls).toContainEqual(["updated_at", DB_TIMESTAMP]);
    expect(table.updates[0]).toMatchObject({ published_at: DB_TIMESTAMP });
  });
});

describe("setVideoStatus — L-011 B5: allowed transitions", () => {
  it.each([
    ["publish", "draft"],
    ["hide", "published"],
    ["unhide", "hidden"],
    ["delete", "draft"],
    ["delete", "published"],
    ["delete", "hidden"],
  ] as [Action, string][])("%s is allowed from %s", async (action, status) => {
    setup(status);
    const result = await run(action);
    expect(result.ok).toBe(true);
    expect(writeAuditRow).toHaveBeenCalledWith(expect.objectContaining({ action: `video.${action}` }));
  });

  it.each([
    ["publish", "published"],
    ["publish", "hidden"],
    ["hide", "draft"],
    ["hide", "hidden"],
    ["unhide", "draft"],
    ["unhide", "published"],
  ] as [Action, string][])("%s is refused from %s", async (action, status) => {
    setup(status);
    const result = await run(action);
    expect(result).toEqual({ ok: false, code: "version_conflict" });
    expect(writeAuditRow).not.toHaveBeenCalled();
    expect(purgeVideo).not.toHaveBeenCalled();
  });

  it.each(["publish", "hide", "unhide", "delete"] as Action[])(
    "%s on a soft-deleted video returns not_found",
    async (action) => {
      setup({ publish: "draft", hide: "published", unhide: "hidden", delete: "draft" }[action], DB_TIMESTAMP);
      const result = await run(action);
      expect(result).toEqual({ ok: false, code: "not_found" });
      expect(writeAuditRow).not.toHaveBeenCalled();
    }
  );
});

describe("setVideoStatus — L-011 B5: audit survives a purge failure", () => {
  it.each([
    ["hide", "published"],
    ["delete", "draft"],
  ] as [Action, string][])("%s still writes its audit row", async (action, status) => {
    setup(status);
    vi.mocked(purgeVideo).mockResolvedValue({ ok: false, code: "purge_failed" });
    const result = await run(action);
    expect(result).toEqual({ ok: false, code: "purge_failed" });
    expect(writeAuditRow).toHaveBeenCalledWith(expect.objectContaining({ action: `video.${action}` }));
  });
});

describe("setVideoStatus — L-011: audit write failure", () => {
  it("keeps the change and logs the failure", async () => {
    setup("draft");
    vi.mocked(writeAuditRow).mockRejectedValue(new Error("db down"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await run("publish");
    expect(result.ok).toBe(true);
    expect(log).toHaveBeenCalledWith(`[video] audit write failed: video.publish ${VIDEO_ID}`);
    log.mockRestore();
  });
});

describe("setVideoStatus — L-011: written values", () => {
  it.each([
    ["delete", "published", { deleted_at: expect.any(String) }],
    ["hide", "published", { status: "hidden", published_at: null }],
    ["unhide", "hidden", { status: "published", published_at: expect.any(String) }],
  ] as [Action, string, Record<string, unknown>][])("%s writes exactly its fields", async (action, status, values) => {
    const table = setup(status);
    expect((await run(action)).ok).toBe(true);
    expect(table.updates).toEqual([values]);
  });
});

describe("setVideoStatus — L-011: only the requested video", () => {
  const FROM: Record<Action, string> = { publish: "draft", hide: "published", unhide: "hidden", delete: "draft" };
  const ACTIONS = Object.keys(FROM) as Action[];

  const target = (action: Action, over: Record<string, unknown> = {}) =>
    makeRow({ status: FROM[action], updated_at: DB_TIMESTAMP, deleted_at: null, ...over });
  const other = (action: Action) =>
    target(action, { id: "00000000-0000-4000-8000-000000000031", title: "Other video" });

  async function runOn(action: Action, rows: Record<string, unknown>[]) {
    const table = fakeVideoTable(rows);
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(table.client);
    return { result: await run(action), table };
  }

  it.each(ACTIONS)("%s changes the requested video and leaves the other one alone", async (action) => {
    const { result, table } = await runOn(action, [other(action), target(action)]);
    expect(result).toMatchObject({ ok: true, video: { id: VIDEO_ID } });
    expect(table.rows[0]).toEqual(other(action));
    expect(table.rows[1]).not.toEqual(target(action));
  });

  it.each(ACTIONS)("%s never changes another video that has the same version", async (action) => {
    const { result, table } = await runOn(action, [
      other(action),
      target(action, { updated_at: "2026-12-26T00:00:00+00:00" }),
    ]);
    expect(result).toEqual({ ok: false, code: "version_conflict" });
    expect(table.rows[0]).toEqual(other(action));
  });

  it.each(ACTIONS)("%s reports a missing video as not_found while others exist", async (action) => {
    const { result, table } = await runOn(action, [other(action)]);
    expect(result).toEqual({ ok: false, code: "not_found" });
    expect(table.rows).toEqual([other(action)]);
  });
});
